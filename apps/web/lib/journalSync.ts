"use client";

/**
 * Offline-first diary sync for the web app (spec §10, §37).
 *
 * Every change is written to this browser's IndexedDB first, then sent to the API. That means writing
 * keeps working when the connection drops, and nothing typed is lost if the tab closes before it syncs.
 *
 *   saved on this device  -> waiting to sync (offline)  -> synced
 *                                             \-> failed (needs attention; the text stays here)
 *
 * Conflicts are never resolved by overwriting. If the entry changed on another device since this one
 * last saw it, the server copy stays as it is and this device's version is saved as a separate
 * "conflicted copy" entry, so both survive.
 *
 * Storage note: standard drafts are stored unencrypted in IndexedDB for this site until they sync and
 * are removed on sign-out. Vault drafts are stored only as ciphertext.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { ApiError } from "@lluvia/api-client";
import type { Entry, EntryCreate, MoodCreate } from "@lluvia/contracts";
import { api } from "@/lib/api";

export type LocalFields = Omit<EntryCreate, "id">;
export type LocalStatus = "local" | "syncing" | "offline" | "synced" | "failed";

interface LocalEntry {
  id: string;
  fields: LocalFields;
  /** Server version these edits build on; null = this entry hasn't reached the server yet. */
  baseVersion: number | null;
  updatedAt: number;
  deleted?: boolean;
  error?: string;
}

export interface LocalUpload {
  id: string;
  entryId: string;
  kind: "photo" | "audio";
  blob: Blob;
  mimeType: string;
  durationMs?: number;
  encrypted: boolean;
  nonce?: string;
  width?: number;
  height?: number;
  createdAt: number;
  error?: string;
}

interface LocalMood { id: string; body: MoodCreate; error?: string }

interface Schema extends DBSchema {
  entries: { key: string; value: LocalEntry };
  uploads: { key: string; value: LocalUpload; indexes: { byEntry: string } };
  moods: { key: string; value: LocalMood };
}

const DB_NAME = "lluvia-journal";
let dbPromise: Promise<IDBPDatabase<Schema>> | null = null;
const db = () => {
  dbPromise ??= openDB<Schema>(DB_NAME, 1, {
    upgrade(d) {
      d.createObjectStore("entries", { keyPath: "id" });
      d.createObjectStore("uploads", { keyPath: "id" }).createIndex("byEntry", "entryId");
      d.createObjectStore("moods", { keyPath: "id" });
    },
  });
  return dbPromise;
};

export type SyncEvent =
  | { type: "saved"; entry: Entry }
  | { type: "conflict"; id: string; copyId: string }
  | { type: "deleted-elsewhere"; id: string; copyId: string }
  | { type: "uploaded"; entryId: string; attachmentId: string }
  | { type: "changed" };

/** Re-encrypts a Vault entry for a new id (ciphertexts are bound to their entry id). Set while unlocked. */
export type VaultReencrypt = (fields: LocalFields, fromId: string, toId: string) => LocalFields | null;

const COMPARE_KEYS: (keyof LocalFields)[] = ["title", "entry_type", "entry_date", "journal_id", "category_id",
  "tags", "is_favourite", "is_pinned", "letter_recipient_label", "unlock_at", "exclude_from_resurfacing",
  "ai_allowed", "vault_ciphertext"];

function sameAsServer(fields: LocalFields, entry: Entry): boolean {
  if (JSON.stringify(fields.body ?? null) !== JSON.stringify(entry.body ?? null) && !fields.is_vault) return false;
  return COMPARE_KEYS.every((k) => {
    const a = fields[k] ?? null, b = (entry as unknown as Record<string, unknown>)[k] ?? null;
    if (k === "journal_id" && a === null) return true; // the server fills in the default journal
    if (k === "unlock_at" && a && b) return new Date(a as string).getTime() === new Date(b as string).getTime();
    return JSON.stringify(a) === JSON.stringify(b);
  });
}

class JournalSyncEngine {
  private status = new Map<string, LocalStatus>();
  private errors = new Map<string, string>();
  private listeners = new Set<() => void>();
  private eventListeners = new Set<(e: SyncEvent) => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private flushing: Promise<void> | null = null;
  private again = false;
  private snapshot = 0;
  reencrypt: VaultReencrypt | null = null;
  pendingCount = 0;

  constructor() {
    if (typeof window === "undefined") return;
    window.addEventListener("online", () => this.schedule(0));
    setInterval(() => { if (this.pendingCount && navigator.onLine) this.schedule(0); }, 30_000);
    void this.refreshCounts().then(() => this.schedule(500));
  }

  // ---- subscription (useSyncExternalStore) ----
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  getSnapshot = () => this.snapshot;
  onEvent(fn: (e: SyncEvent) => void) { this.eventListeners.add(fn); return () => { this.eventListeners.delete(fn); }; }
  private emit(e?: SyncEvent) {
    this.snapshot++;
    this.listeners.forEach((l) => l());
    if (e) this.eventListeners.forEach((l) => l(e));
  }
  statusOf(id: string): LocalStatus | undefined { return this.status.get(id); }
  errorOf(id: string): string | undefined { return this.errors.get(id); }
  private set(id: string, s: LocalStatus, error?: string) {
    this.status.set(id, s);
    if (error) this.errors.set(id, error); else this.errors.delete(id);
    this.emit();
  }

  private async refreshCounts() {
    const d = await db();
    this.pendingCount = (await d.count("entries")) + (await d.count("uploads")) + (await d.count("moods"));
    for (const e of await d.getAll("entries")) {
      if (!this.status.has(e.id)) this.status.set(e.id, e.error ? "failed" : navigator.onLine ? "local" : "offline");
      if (e.error) this.errors.set(e.id, e.error);
    }
    this.emit({ type: "changed" });
  }

  // ---- local reads (for drafts that haven't synced) ----
  async localEntry(id: string) { return (await db()).get("entries", id); }
  async localEntries() { return (await db()).getAll("entries"); }
  async localUploads(entryId: string) { return (await db()).getAllFromIndex("uploads", "byEntry", entryId); }
  async allUploads() { return (await db()).getAll("uploads"); }
  async localMoods() { return (await db()).getAll("moods"); }

  // ---- writes ----
  /** Save the editor's current state on this device, then sync. `serverVersion` is the version the editor loaded. */
  async saveEntry(id: string, fields: LocalFields, serverVersion: number | null) {
    const d = await db();
    const existing = await d.get("entries", id);
    await d.put("entries", { id, fields, baseVersion: existing ? existing.baseVersion : serverVersion,
      updatedAt: Date.now() });
    this.set(id, navigator.onLine ? "local" : "offline");
    await this.refreshCounts();
    this.schedule(400);
  }

  async deleteEntry(id: string, onServer: boolean) {
    const d = await db();
    for (const u of await d.getAllFromIndex("uploads", "byEntry", id)) await d.delete("uploads", u.id);
    if (!onServer) {
      const local = await d.get("entries", id);
      if (!local || local.baseVersion === null) {
        await d.delete("entries", id);
        this.status.delete(id);
        await this.refreshCounts();
        return;
      }
    }
    const prev = await d.get("entries", id);
    await d.put("entries", { id, fields: prev?.fields ?? ({} as LocalFields), baseVersion: prev?.baseVersion ?? 0,
      updatedAt: Date.now(), deleted: true });
    await this.refreshCounts();
    this.schedule(0);
  }

  async addUpload(u: Omit<LocalUpload, "createdAt">) {
    await (await db()).put("uploads", { ...u, createdAt: Date.now() });
    await this.refreshCounts();
    this.schedule(200);
  }

  async removeUpload(id: string) {
    await (await db()).delete("uploads", id);
    await this.refreshCounts();
  }

  async recordMood(body: MoodCreate) {
    await (await db()).put("moods", { id: body.id, body });
    await this.refreshCounts();
    this.schedule(0);
  }

  /** Remove every local draft, queued upload and mood (sign-out, or "clear this device"). */
  async clearAll() {
    const d = await db();
    await Promise.all([d.clear("entries"), d.clear("uploads"), d.clear("moods")]);
    this.status.clear();
    this.errors.clear();
    await this.refreshCounts();
  }

  retry(id?: string) {
    if (id) this.errors.delete(id);
    this.schedule(0, true);
  }

  // ---- sync ----
  private schedule(ms: number, includeFailed = false) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(includeFailed), ms);
  }

  flush(includeFailed = false): Promise<void> {
    if (this.flushing) { this.again = true; return this.flushing; }
    // One tab syncs at a time: tabs share this IndexedDB, and two sending the same draft would conflict.
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    const job = locks
      ? locks.request("lluvia-journal-sync", () => this.run(includeFailed)).then(() => undefined)
      : this.run(includeFailed);
    this.flushing = job.finally(() => {
      this.flushing = null;
      if (this.again) { this.again = false; this.schedule(300); }
    });
    return this.flushing;
  }

  private async run(includeFailed: boolean) {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      for (const e of await this.localEntries()) this.status.set(e.id, e.error ? "failed" : "offline");
      this.emit();
      return;
    }
    const d = await db();
    try {
      for (const rec of await d.getAll("entries")) {
        if (rec.error && !includeFailed) continue;
        await this.syncEntry(rec);
      }
      for (const u of await d.getAll("uploads")) {
        if (u.error && !includeFailed) continue;
        const entry = await d.get("entries", u.entryId);
        if (entry && entry.baseVersion === null) continue; // the entry must reach the server first
        await this.syncUpload(u);
      }
      for (const m of await d.getAll("moods")) {
        if (m.error && !includeFailed) continue;
        if (m.body.entry_id) {
          const entry = await d.get("entries", m.body.entry_id);
          if (entry && entry.baseVersion === null) continue;
        }
        await this.syncMood(m);
      }
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "network_unavailable")) throw err;
      for (const e of await this.localEntries()) if (!e.error) this.status.set(e.id, "offline");
      this.emit();
    } finally {
      await this.refreshCounts();
    }
  }

  private async syncEntry(rec: LocalEntry) {
    const d = await db();
    const sentAt = rec.updatedAt;
    this.set(rec.id, "syncing");
    try {
      if (rec.deleted) {
        try { await api.journal.remove(rec.id); } catch (err) {
          if (!(err instanceof ApiError && err.status === 404)) throw err;
        }
        await d.delete("entries", rec.id);
        this.status.delete(rec.id);
        this.emit({ type: "changed" });
        return;
      }
      const entry = rec.baseVersion === null
        ? await api.journal.create({ id: rec.id, ...rec.fields })
        : await api.journal.update(rec.id, { ...this.patchFields(rec.fields), version: rec.baseVersion });
      // A retried create returns the existing entry. If it was changed elsewhere since (version > 1) and
      // doesn't hold what this device sent, keep both rather than overwrite either.
      if (rec.baseVersion === null && entry.version > 1 && !sameAsServer(rec.fields, entry)) {
        await this.keepBoth({ ...rec, baseVersion: entry.version }, "conflict");
        return;
      }
      const latest = await d.get("entries", rec.id);
      if (latest && latest.updatedAt === sentAt) {
        // The server's copy is now authoritative (it may normalise fields, e.g. fill in the default journal).
        await d.delete("entries", rec.id);
        this.set(rec.id, "synced");
      } else if (latest) {
        // More typing arrived while this was being sent: send that on top of the new version.
        await d.put("entries", { ...latest, baseVersion: entry.version, error: undefined });
        this.set(rec.id, "local");
        this.again = true;
      }
      this.emit({ type: "saved", entry });
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === "network_unavailable") { this.set(rec.id, "offline"); throw err; }
      if (err.code === "version_conflict") {
        // Another tab or device may already have sent exactly this: nothing to keep twice.
        const current = (err.details as { current?: Entry } | undefined)?.current;
        const latest = await d.get("entries", rec.id);
        if (current && latest && latest.updatedAt === sentAt && sameAsServer(rec.fields, current)) {
          await d.delete("entries", rec.id);
          this.set(rec.id, "synced");
          this.emit({ type: "saved", entry: current });
          return;
        }
      }
      if (err.code === "version_conflict" || err.code === "entry_deleted" || (err.status === 404 && rec.baseVersion !== null)) {
        await this.keepBoth(rec, err.code === "version_conflict" ? "conflict" : "deleted-elsewhere");
        return;
      }
      await d.put("entries", { ...rec, error: err.message });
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

  /** The server copy changed (or was deleted) elsewhere: keep it, and save this device's version as a copy. */
  private async keepBoth(rec: LocalEntry, kind: "conflict" | "deleted-elsewhere") {
    const d = await db();
    const copyId = crypto.randomUUID();
    let fields: LocalFields | null = rec.fields;
    if (rec.fields.is_vault) {
      fields = this.reencrypt?.(rec.fields, rec.id, copyId) ?? null;
      if (!fields) {  // needs the Vault unlocked to re-encrypt for a new id; try again later
        await d.put("entries", { ...rec, error: "Unlock your Vault to finish syncing this entry." });
        this.set(rec.id, "failed", "Unlock your Vault to finish syncing this entry.");
        return;
      }
    } else {
      const title = rec.fields.title?.trim() || "Untitled";
      fields = { ...rec.fields, title: `${title} (conflicted copy)`.slice(0, 200) };
    }
    await d.put("entries", { id: copyId, fields, baseVersion: null, updatedAt: Date.now() });
    for (const u of await d.getAllFromIndex("uploads", "byEntry", rec.id)) {
      if (kind === "deleted-elsewhere") await d.put("uploads", { ...u, entryId: copyId });
    }
    await d.delete("entries", rec.id);
    this.status.delete(rec.id);
    this.set(copyId, "local");
    this.emit({ type: kind, id: rec.id, copyId });
    this.again = true;
  }

  private async syncUpload(u: LocalUpload) {
    const d = await db();
    const form = new FormData();
    form.append("id", u.id);
    form.append("kind", u.kind);
    form.append("file", u.blob, u.kind === "photo" ? "photo" : "voice-note");
    if (u.durationMs !== undefined) form.append("duration_ms", String(Math.round(u.durationMs)));
    if (u.encrypted) {
      form.append("encrypted", "true");
      form.append("encryption_nonce", u.nonce!);
      form.append("mime_type", u.mimeType);
      if (u.width) form.append("width", String(u.width));
      if (u.height) form.append("height", String(u.height));
    } else {
      form.append("mime_type", u.mimeType);
    }
    try {
      await api.journal.upload(u.entryId, form);
      await d.delete("uploads", u.id);
      this.emit({ type: "uploaded", entryId: u.entryId, attachmentId: u.id });
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === "network_unavailable") throw err;
      if (err.status === 404) { await d.delete("uploads", u.id); return; }  // entry deleted
      await d.put("uploads", { ...u, error: err.message });
      this.emit({ type: "changed" });
    }
  }

  private async syncMood(m: LocalMood) {
    const d = await db();
    try {
      await api.moods.record(m.body);
      await d.delete("moods", m.id);
      this.emit({ type: "changed" });
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === "network_unavailable") throw err;
      if (err.code === "mood_deleted") { await d.delete("moods", m.id); return; }
      await d.put("moods", { ...m, error: err.message });
    }
  }
}

let engine: JournalSyncEngine | null = null;
export function journalSync(): JournalSyncEngine {
  engine ??= new JournalSyncEngine();
  return engine;
}

/** Sign-out: remove local drafts and the offline app cache from this browser. */
export async function clearJournalDevice() {
  if (typeof window === "undefined") return;
  try { await journalSync().clearAll(); } catch { /* storage unavailable */ }
  try {
    if ("caches" in window) for (const k of await caches.keys()) if (k.startsWith("lluvia-")) await caches.delete(k);
  } catch { /* ignore */ }
}
