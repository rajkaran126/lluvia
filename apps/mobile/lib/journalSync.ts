/**
 * Offline-first diary sync for the phone (spec §10, §37). The same rules as the web app's engine
 * (apps/web/lib/journalSync.ts):
 *
 *   saved on this phone -> waiting to sync (offline) -> synced
 *                                           \-> failed (needs attention; the text stays here)
 *
 * Conflicts never overwrite: if an entry changed on another device since this phone last saw it, the
 * server copy stays and this phone's version is saved as a separate "conflicted copy".
 *
 * Storage: the outbox (unsynced entries, moods and the list of queued files) is one file in the app's
 * private documents folder, encrypted with XChaCha20-Poly1305 under a random key kept in the iOS Keychain
 * / Android Keystore (SecureStore). Queued photos and voice notes are separate files in the same private
 * folder: standard ones are stored as they are (protected by the OS app sandbox), Vault ones only as
 * ciphertext. Everything is deleted once it syncs, and on sign-out.
 */
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { Directory, File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { AppState } from "react-native";
import { ApiError } from "@lluvia/api-client";
import type { Entry, EntryCreate, MoodCreate } from "@lluvia/contracts";
import { fromBase64, toBase64 } from "@lluvia/vault-crypto";
import { api } from "@/lib/api";
import { newId, randomBytes } from "@/lib/journal";

export type LocalFields = Omit<EntryCreate, "id">;
export type LocalStatus = "local" | "syncing" | "offline" | "synced" | "failed";

export interface LocalEntry {
  id: string;
  fields: LocalFields;
  /** Server version these edits build on; null = not on the server yet. */
  baseVersion: number | null;
  updatedAt: number;
  deleted?: boolean;
  error?: string;
}

export interface LocalUpload {
  id: string;
  entryId: string;
  kind: "photo" | "audio";
  /** File in the private uploads folder (ciphertext for Vault files). */
  path: string;
  mimeType: string;
  durationMs?: number;
  encrypted: boolean;
  nonce?: string;
  width?: number;
  height?: number;
  createdAt: number;
  error?: string;
}

export interface LocalMood { id: string; body: MoodCreate; error?: string }

interface Outbox { entries: Record<string, LocalEntry>; uploads: Record<string, LocalUpload>; moods: Record<string, LocalMood> }

export type SyncEvent =
  | { type: "saved"; entry: Entry }
  | { type: "conflict"; id: string; copyId: string }
  | { type: "deleted-elsewhere"; id: string; copyId: string }
  | { type: "uploaded"; entryId: string; attachmentId: string }
  | { type: "changed" };

export type VaultReencrypt = (fields: LocalFields, fromId: string, toId: string) => LocalFields | null;

const KEY_NAME = "lluvia.journal.outbox-key";
const AAD = new TextEncoder().encode("lluvia-outbox-v1");
const folder = () => new Directory(Paths.document, "journal");
const outboxFile = () => new File(folder(), "outbox.bin");
export const uploadsFolder = () => new Directory(folder(), "uploads");

async function deviceKey(): Promise<Uint8Array> {
  const stored = await SecureStore.getItemAsync(KEY_NAME);
  if (stored) return fromBase64(stored);
  const key = randomBytes(32);
  await SecureStore.setItemAsync(KEY_NAME, toBase64(key), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  return key;
}

const COMPARE_KEYS: (keyof LocalFields)[] = ["title", "entry_type", "entry_date", "journal_id", "category_id", "tags",
  "is_favourite", "is_pinned", "letter_recipient_label", "unlock_at", "exclude_from_resurfacing", "ai_allowed", "vault_ciphertext"];

function sameAsServer(fields: LocalFields, entry: Entry): boolean {
  if (!fields.is_vault && JSON.stringify(fields.body ?? null) !== JSON.stringify(entry.body ?? null)) return false;
  return COMPARE_KEYS.every((k) => {
    const a = fields[k] ?? null, b = (entry as unknown as Record<string, unknown>)[k] ?? null;
    if (k === "journal_id" && a === null) return true;
    if (k === "unlock_at" && a && b) return new Date(a as string).getTime() === new Date(b as string).getTime();
    return JSON.stringify(a) === JSON.stringify(b);
  });
}

class JournalSyncEngine {
  private box: Outbox = { entries: {}, uploads: {}, moods: {} };
  private loaded: Promise<void> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private status = new Map<string, LocalStatus>();
  private errors = new Map<string, string>();
  private listeners = new Set<() => void>();
  private eventListeners = new Set<(e: SyncEvent) => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flushing: Promise<void> | null = null;
  private again = false;
  private snapshot = 0;
  offline = false;
  reencrypt: VaultReencrypt | null = null;

  constructor() {
    setInterval(() => { if (this.pendingCount) this.schedule(0); }, 30_000);
    AppState.addEventListener("change", (s) => { if (s === "active") this.schedule(0); });
    void this.load().then(() => this.schedule(500));
  }

  // ---- storage ----
  private load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        const f = outboxFile();
        if (!f.exists) return;
        const raw = await f.bytes();
        const plain = xchacha20poly1305(await deviceKey(), raw.slice(0, 24), AAD).decrypt(raw.slice(24));
        this.box = JSON.parse(new TextDecoder().decode(plain)) as Outbox;
        for (const e of Object.values(this.box.entries)) this.status.set(e.id, e.error ? "failed" : "local");
      } catch {
        // Unreadable (e.g. the Keychain item was removed): start empty rather than crash. Nothing synced is lost.
        this.box = { entries: {}, uploads: {}, moods: {} };
      }
      this.emit({ type: "changed" });
    })();
    return this.loaded;
  }

  private save(): Promise<void> {
    const snapshot = JSON.stringify(this.box);
    this.writing = this.writing.then(async () => {
      const dir = folder();
      if (!dir.exists) dir.create({ intermediates: true });
      const nonce = randomBytes(24);
      const sealed = xchacha20poly1305(await deviceKey(), nonce, AAD).encrypt(new TextEncoder().encode(snapshot));
      const out = new Uint8Array(24 + sealed.length);
      out.set(nonce);
      out.set(sealed, 24);
      const f = outboxFile();
      if (!f.exists) f.create();
      await f.write(out);
    }).catch(() => { /* disk full or similar: the in-memory copy still syncs */ });
    return this.writing;
  }

  // ---- subscription ----
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snapshot;
  onEvent(fn: (e: SyncEvent) => void) { this.eventListeners.add(fn); return () => { this.eventListeners.delete(fn); }; }
  private emit(e?: SyncEvent) {
    this.snapshot++;
    this.listeners.forEach((l) => l());
    if (e) this.eventListeners.forEach((l) => l(e));
  }
  private set(id: string, s: LocalStatus, error?: string) {
    this.status.set(id, s);
    if (error) this.errors.set(id, error); else this.errors.delete(id);
    this.emit();
  }
  statusOf(id: string) { return this.status.get(id); }
  errorOf(id: string) { return this.errors.get(id); }
  get pendingCount() {
    return Object.keys(this.box.entries).length + Object.keys(this.box.uploads).length + Object.keys(this.box.moods).length;
  }

  // ---- reads ----
  async localEntry(id: string) { await this.load(); return this.box.entries[id]; }
  async localEntries() { await this.load(); return Object.values(this.box.entries); }
  async localUploads(entryId: string) { await this.load(); return Object.values(this.box.uploads).filter((u) => u.entryId === entryId); }
  async localMoods() { await this.load(); return Object.values(this.box.moods); }

  // ---- writes ----
  async saveEntry(id: string, fields: LocalFields, serverVersion: number | null) {
    await this.load();
    const existing = this.box.entries[id];
    this.box.entries[id] = { id, fields, baseVersion: existing ? existing.baseVersion : serverVersion, updatedAt: Date.now() };
    await this.save();
    this.set(id, this.offline ? "offline" : "local");
    this.schedule(400);
  }

  async deleteEntry(id: string, onServer: boolean) {
    await this.load();
    for (const u of Object.values(this.box.uploads)) if (u.entryId === id) this.dropUpload(u.id);
    const local = this.box.entries[id];
    if (!onServer && (!local || local.baseVersion === null)) {
      delete this.box.entries[id];
      this.status.delete(id);
    } else {
      this.box.entries[id] = { id, fields: local?.fields ?? ({} as LocalFields), baseVersion: local?.baseVersion ?? 0,
        updatedAt: Date.now(), deleted: true };
    }
    await this.save();
    this.emit({ type: "changed" });
    this.schedule(0);
  }

  /** Queue a file. `source` is moved into the private uploads folder. */
  async addUpload(u: Omit<LocalUpload, "createdAt" | "path"> & { source: File }) {
    await this.load();
    const dir = uploadsFolder();
    if (!dir.exists) dir.create({ intermediates: true });
    const dest = new File(dir, u.id);
    if (dest.exists) dest.delete();
    await u.source.move(dest);
    const { source: _s, ...rest } = u;
    this.box.uploads[u.id] = { ...rest, path: dest.uri, createdAt: Date.now() };
    await this.save();
    this.emit({ type: "changed" });
    this.schedule(200);
  }

  private dropUpload(id: string) {
    const u = this.box.uploads[id];
    if (!u) return;
    try { const f = new File(u.path); if (f.exists) f.delete(); } catch { /* already gone */ }
    delete this.box.uploads[id];
  }

  async removeUpload(id: string) {
    await this.load();
    this.dropUpload(id);
    await this.save();
    this.emit({ type: "changed" });
  }

  async recordMood(body: MoodCreate) {
    await this.load();
    this.box.moods[body.id] = { id: body.id, body };
    await this.save();
    this.emit({ type: "changed" });
    this.schedule(0);
  }

  async clearAll() {
    this.box = { entries: {}, uploads: {}, moods: {} };
    this.status.clear();
    this.errors.clear();
    await this.writing;
    try { const dir = folder(); if (dir.exists) dir.delete(); } catch { /* ignore */ }
    await SecureStore.deleteItemAsync(KEY_NAME);
    this.emit({ type: "changed" });
  }

  retry(id?: string) {
    if (id) {
      this.errors.delete(id);
      const e = this.box.entries[id];
      if (e) delete e.error;
    }
    this.schedule(0, true);
  }

  // ---- sync ----
  private schedule(ms: number, includeFailed = false) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(includeFailed), ms);
  }

  flush(includeFailed = false): Promise<void> {
    if (this.flushing) { this.again = true; return this.flushing; }
    this.flushing = this.run(includeFailed).finally(() => {
      this.flushing = null;
      if (this.again) { this.again = false; this.schedule(300); }
    });
    return this.flushing;
  }

  private async run(includeFailed: boolean) {
    await this.load();
    try {
      for (const rec of Object.values(this.box.entries)) {
        if (rec.error && !includeFailed) continue;
        await this.syncEntry(rec);
      }
      for (const u of Object.values(this.box.uploads)) {
        if (u.error && !includeFailed) continue;
        if (this.box.entries[u.entryId]?.baseVersion === null) continue;  // the entry must reach the server first
        await this.syncUpload(u);
      }
      for (const m of Object.values(this.box.moods)) {
        if (m.error && !includeFailed) continue;
        if (m.body.entry_id && this.box.entries[m.body.entry_id]?.baseVersion === null) continue;
        await this.syncMood(m);
      }
      this.offline = false;
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "network_unavailable")) throw err;
      this.offline = true;
      for (const e of Object.values(this.box.entries)) if (!e.error) this.status.set(e.id, "offline");
    } finally {
      await this.save();
      this.emit({ type: "changed" });
    }
  }

  private async syncEntry(rec: LocalEntry) {
    const sentAt = rec.updatedAt;
    this.set(rec.id, "syncing");
    try {
      if (rec.deleted) {
        try { await api.journal.remove(rec.id); } catch (err) {
          if (!(err instanceof ApiError && err.status === 404)) throw err;
        }
        delete this.box.entries[rec.id];
        this.status.delete(rec.id);
        return;
      }
      const entry = rec.baseVersion === null
        ? await api.journal.create({ id: rec.id, ...rec.fields })
        : await api.journal.update(rec.id, { ...this.patchFields(rec.fields), version: rec.baseVersion });
      if (rec.baseVersion === null && entry.version > 1 && !sameAsServer(rec.fields, entry)) {
        await this.keepBoth({ ...rec, baseVersion: entry.version }, "conflict");
        return;
      }
      const latest = this.box.entries[rec.id];
      if (latest && latest.updatedAt === sentAt) {
        delete this.box.entries[rec.id];
        this.set(rec.id, "synced");
      } else if (latest) {
        this.box.entries[rec.id] = { ...latest, baseVersion: entry.version, error: undefined };
        this.set(rec.id, "local");
        this.again = true;
      }
      this.emit({ type: "saved", entry });
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === "network_unavailable") { this.set(rec.id, "offline"); throw err; }
      if (err.code === "version_conflict") {
        const current = (err.details as { current?: Entry } | undefined)?.current;
        const latest = this.box.entries[rec.id];
        if (current && latest && latest.updatedAt === sentAt && sameAsServer(rec.fields, current)) {
          delete this.box.entries[rec.id];
          this.set(rec.id, "synced");
          this.emit({ type: "saved", entry: current });
          return;
        }
      }
      if (err.code === "version_conflict" || err.code === "entry_deleted" || (err.status === 404 && rec.baseVersion !== null)) {
        await this.keepBoth(rec, err.code === "version_conflict" ? "conflict" : "deleted-elsewhere");
        return;
      }
      this.box.entries[rec.id] = { ...rec, error: err.message };
      this.set(rec.id, "failed", err.message);
    }
  }

  private patchFields(f: LocalFields) {
    const { is_vault: _v, vault_key_id: _k, ...rest } = f;
    if (f.is_vault) {
      const { vault_ciphertext, vault_nonce, entry_type, entry_date, journal_id, is_favourite, is_pinned, unlock_at,
        exclude_from_resurfacing } = rest;
      return { vault_ciphertext: vault_ciphertext ?? undefined, vault_nonce: vault_nonce ?? undefined, entry_type,
        entry_date, journal_id, is_favourite, is_pinned, unlock_at, exclude_from_resurfacing };
    }
    const { vault_ciphertext: _c, vault_nonce: _n, ...plain } = rest;
    return plain;
  }

  private async keepBoth(rec: LocalEntry, kind: "conflict" | "deleted-elsewhere") {
    const copyId = newId();
    let fields: LocalFields | null = rec.fields;
    if (rec.fields.is_vault) {
      fields = this.reencrypt?.(rec.fields, rec.id, copyId) ?? null;
      if (!fields) {
        const message = "Unlock your Vault to finish syncing this entry.";
        this.box.entries[rec.id] = { ...rec, error: message };
        this.set(rec.id, "failed", message);
        return;
      }
    } else {
      fields = { ...rec.fields, title: `${rec.fields.title?.trim() || "Untitled"} (conflicted copy)`.slice(0, 200) };
    }
    this.box.entries[copyId] = { id: copyId, fields, baseVersion: null, updatedAt: Date.now() };
    if (kind === "deleted-elsewhere") {
      for (const u of Object.values(this.box.uploads)) if (u.entryId === rec.id) u.entryId = copyId;
    }
    delete this.box.entries[rec.id];
    this.status.delete(rec.id);
    this.set(copyId, "local");
    this.emit({ type: kind, id: rec.id, copyId });
    this.again = true;
  }

  private async syncUpload(u: LocalUpload) {
    const form = new FormData();
    form.append("id", u.id);
    form.append("kind", u.kind);
    // React Native's FormData sends a file from its URI.
    form.append("file", { uri: u.path, name: u.kind === "photo" ? "photo" : "voice-note",
      type: u.encrypted ? "application/octet-stream" : u.mimeType } as unknown as Blob);
    form.append("mime_type", u.mimeType);
    if (u.durationMs !== undefined) form.append("duration_ms", String(Math.round(u.durationMs)));
    if (u.encrypted) {
      form.append("encrypted", "true");
      form.append("encryption_nonce", u.nonce!);
      if (u.width) form.append("width", String(u.width));
      if (u.height) form.append("height", String(u.height));
    }
    try {
      await api.journal.upload(u.entryId, form);
      this.dropUpload(u.id);
      this.emit({ type: "uploaded", entryId: u.entryId, attachmentId: u.id });
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === "network_unavailable") throw err;
      if (err.status === 404) { this.dropUpload(u.id); return; }
      this.box.uploads[u.id] = { ...u, error: err.message };
    }
  }

  private async syncMood(m: LocalMood) {
    try {
      await api.moods.record(m.body);
      delete this.box.moods[m.id];
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === "network_unavailable") throw err;
      if (err.code === "mood_deleted") { delete this.box.moods[m.id]; return; }
      this.box.moods[m.id] = { ...m, error: err.message };
    }
  }
}

let engine: JournalSyncEngine | null = null;
export function journalSync(): JournalSyncEngine {
  engine ??= new JournalSyncEngine();
  return engine;
}
