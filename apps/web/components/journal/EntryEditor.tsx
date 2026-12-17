"use client";

/**
 * One diary entry: distraction-free writing with autosave, local draft persistence, attachments,
 * moods, letters, privacy options and full-screen mode (spec §6.4, §13, §16).
 *
 * Every keystroke is saved to this device first (IndexedDB) and synced by the journal sync engine.
 * The version the editor loaded is pinned, so a change made on another device is never overwritten:
 * it is kept, and this device's text is saved alongside it as a conflicted copy.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Entry, EntryType, JournalDoc, MoodRecord } from "@lluvia/contracts";
import { ApiError } from "@lluvia/api-client";
import { encryptFile } from "@lluvia/vault-crypto";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { EntryAI } from "@/components/journal/EntryAI";
import { MoodPicker, type MoodChoice } from "@/components/journal/MoodPicker";
import { AttachmentCard, RichEditor, insertAttachment, type AttachmentView } from "@/components/journal/RichEditor";
import { VaultUnlock } from "@/components/journal/VaultUnlock";
import { VoiceRecorder } from "@/components/journal/VoiceRecorder";
import { api } from "@/lib/api";
import { errorMessage, parseTags } from "@/lib/circle";
import {
  ENTRY_TYPES, LETTER_TYPES, docText, emptyDoc, journalError, moodInfo, newId, randomBytes, readingMinutes, wordCount,
} from "@/lib/journal";
import { blobBytes, decryptedObjectUrl, preparePhoto } from "@/lib/journalMedia";
import { journalSync, type LocalFields, type LocalUpload } from "@/lib/journalSync";
import {
  invalidateIntelligence, invalidateJournal, queryKeys, useCategories, useEntry, useNotebooks, usePreferences,
} from "@/lib/queries";
import { useVault } from "@/lib/vault";

interface Form {
  title: string;
  body: JournalDoc;
  entry_type: EntryType;
  entry_date: string;
  journal_id: string | null;
  category_id: string | null;
  tags: string[];
  is_favourite: boolean;
  is_pinned: boolean;
  letter_recipient_label: string;
  unlock_at: string | null;
  exclude_from_resurfacing: boolean;
  ai_allowed: boolean;
  is_vault: boolean;
  transcripts: Record<string, string>;
}

export interface NewEntryDefaults { entry_type: EntryType; entry_date: string; vault: boolean; journal_id: string | null }

const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

function formFromPlain(e: Pick<Entry, "entry_type" | "entry_date" | "journal_id" | "is_favourite" | "is_pinned"
  | "unlock_at" | "exclude_from_resurfacing"> & Partial<Entry>): Form {
  return {
    title: e.title ?? "", body: e.body ?? emptyDoc(), entry_type: e.entry_type, entry_date: e.entry_date,
    journal_id: e.journal_id, category_id: e.category_id ?? null, tags: e.tags ?? [], is_favourite: e.is_favourite,
    is_pinned: e.is_pinned, letter_recipient_label: e.letter_recipient_label ?? "", unlock_at: e.unlock_at ?? null,
    exclude_from_resurfacing: e.exclude_from_resurfacing, ai_allowed: e.ai_allowed ?? false, is_vault: Boolean(e.is_vault),
    transcripts: {},
  };
}

export function EntryEditor({ entryId, isNew, defaults, onDeleted, onOpen, onBack }: {
  entryId: string;
  isNew: boolean;
  defaults: NewEntryDefaults;
  onDeleted: () => void;
  onOpen: (id: string) => void;
  onBack?: () => void;
}) {
  const qc = useQueryClient();
  const vault = useVault();
  const engine = journalSync();
  useSyncExternalStore(engine.subscribe, engine.getSnapshot, () => 0);
  const server = useEntry(entryId);
  const notebooks = useNotebooks();
  const categories = useCategories();
  const prefs = usePreferences();

  const [form, setForm] = useState<Form | null>(null);
  const [local, setLocal] = useState<Awaited<ReturnType<typeof engine.localEntry>> | null | undefined>(undefined);
  const [uploads, setUploads] = useState<LocalUpload[]>([]);
  const [localMoods, setLocalMoods] = useState<MoodRecord[]>([]);
  const [editorKey, setEditorKey] = useState(0);
  const [pendingSave, setPendingSave] = useState(false);
  const [notice, setNotice] = useState<{ text: string; copyId?: string } | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [derived, setDerived] = useState(0);
  const [deleteDerived, setDeleteDerived] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [confirmSeal, setConfirmSeal] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  // The opening time is only applied when the person presses "Seal letter", never by autosave.
  const [unlockInput, setUnlockInput] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const baseVersion = useRef<number | null>(null);
  const formRef = useRef<Form | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  formRef.current = form;

  const notFound = server.error instanceof ApiError && server.error.status === 404;
  const entry = server.data;

  const loadLocal = useCallback(async () => {
    const [rec, ups, moods] = await Promise.all([engine.localEntry(entryId), engine.localUploads(entryId), engine.localMoods()]);
    setLocal(rec ?? null);
    setUploads(ups);
    setLocalMoods(moods.filter((m) => m.body.entry_id === entryId).map((m) => ({
      id: m.id, mood: m.body.mood, custom_label: m.body.custom_label ?? null, intensity: m.body.intensity ?? null,
      note: m.body.note ?? null, recorded_at: m.body.recorded_at, local_date: m.body.local_date ?? "", entry_id: entryId,
      version: 0,
    })));
    return rec;
  }, [engine, entryId]);

  useEffect(() => { void loadLocal(); }, [loadLocal]);

  // ---- initialise the form once: unsynced local edits win, then the server copy, then new-entry defaults ----
  const vaultEntry = local?.fields.is_vault ?? entry?.is_vault ?? (isNew && defaults.vault);
  const needsUnlock = vaultEntry && !vault.unlocked;
  useEffect(() => {
    if (form || local === undefined || needsUnlock) return;
    if (local && !local.deleted) {
      const f = local.fields;
      let base = formFromPlain({ ...f, journal_id: f.journal_id ?? null, entry_type: f.entry_type ?? "daily",
        is_favourite: !!f.is_favourite, is_pinned: !!f.is_pinned, unlock_at: f.unlock_at ?? null,
        exclude_from_resurfacing: !!f.exclude_from_resurfacing, is_vault: !!f.is_vault } as never);
      if (f.is_vault) {
        const p = vault.decrypt(entryId, f.vault_ciphertext ?? null, f.vault_nonce ?? null);
        if (!p) return;
        base = { ...base, title: p.title ?? "", body: p.body ?? emptyDoc(), tags: p.tags, letter_recipient_label:
          p.letter_recipient_label ?? "", transcripts: p.transcripts ?? {} };
      }
      baseVersion.current = local.baseVersion;
      setForm(base);
      return;
    }
    if (server.isLoading) return;
    if (entry && !entry.sealed) {
      let base = formFromPlain(entry);
      if (entry.is_vault) {
        const p = vault.decrypt(entryId, entry.vault_ciphertext, entry.vault_nonce);
        if (!p) return;
        base = { ...base, title: p.title ?? "", body: p.body ?? emptyDoc(), tags: p.tags,
          letter_recipient_label: p.letter_recipient_label ?? "", transcripts: p.transcripts ?? {} };
      }
      baseVersion.current = entry.version;
      setForm(base);
    } else if (notFound && isNew) {
      baseVersion.current = null;
      setForm({ ...formFromPlain({ entry_type: defaults.entry_type, entry_date: defaults.entry_date,
        journal_id: defaults.journal_id, is_favourite: false, is_pinned: false, unlock_at: null,
        exclude_from_resurfacing: false }), is_vault: defaults.vault });
    }
  }, [form, local, needsUnlock, server.isLoading, entry, notFound, isNew, defaults, vault, entryId]);

  // ---- saving ----
  const toFields = useCallback((f: Form): LocalFields => {
    const isLetter = LETTER_TYPES.includes(f.entry_type);
    const unlock_at = f.entry_type === "future_letter" ? f.unlock_at : null;
    const common = { entry_type: f.entry_type, entry_date: f.entry_date, journal_id: f.journal_id,
      is_favourite: f.is_favourite, is_pinned: f.is_pinned, unlock_at, exclude_from_resurfacing: f.exclude_from_resurfacing };
    if (f.is_vault) {
      const enc = vault.encrypt(entryId, { v: 1, title: f.title.trim() || null, body: f.body, tags: f.tags,
        letter_recipient_label: isLetter ? f.letter_recipient_label.trim() || null : null, transcripts: f.transcripts });
      return { ...common, is_vault: true, vault_key_id: vault.status?.key_id ?? null, ...enc };
    }
    return { ...common, title: f.title.trim() || null, body: f.body, category_id: f.category_id, tags: f.tags,
      letter_recipient_label: isLetter ? f.letter_recipient_label.trim() || null : null, ai_allowed: f.ai_allowed };
  }, [vault, entryId]);

  const persist = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const f = formRef.current;
    if (!f) return;
    if (f.is_vault && !vault.unlocked) return;
    setPendingSave(false);
    await engine.saveEntry(entryId, toFields(f), baseVersion.current);
    await loadLocal();
  }, [engine, entryId, toFields, vault.unlocked, loadLocal]);

  const update = useCallback((patch: Partial<Form>) => {
    setForm((f) => (f ? { ...f, ...patch } : f));
    setPendingSave(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), 800);
  }, [persist]);

  // Save on leave (switching entries, closing the tab).
  useEffect(() => {
    const flush = () => { if (timer.current) void persist(); };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [persist]);

  // ---- sync events ----
  useEffect(() => engine.onEvent((e) => {
    if (e.type === "saved" && e.entry.id === entryId) {
      baseVersion.current = e.entry.version;
      if (e.entry.sealed) setForm(null);
      void loadLocal();
    } else if ((e.type === "conflict" || e.type === "deleted-elsewhere") && e.id === entryId) {
      setNotice({
        copyId: e.copyId,
        text: e.type === "conflict"
          ? "This entry was also changed on another device. Both versions are kept: the other device's version is shown here, and your edits are saved as a conflicted copy."
          : "This entry was deleted on another device. Your edits were kept as a new entry.",
      });
      setForm(null);
      setLocal(undefined);
      void qc.invalidateQueries({ queryKey: queryKeys.entry(entryId) }).then(loadLocal);
      setEditorKey((k) => k + 1);
    } else if ((e.type === "uploaded" && e.entryId === entryId) || e.type === "changed") {
      void loadLocal();
    }
  }), [engine, entryId, qc, loadLocal]);

  // Live update: another device saved a newer version and this device has nothing unsynced.
  useEffect(() => {
    if (!entry || !form || entry.sealed || baseVersion.current === null) return;
    const status = engine.statusOf(entryId);
    if (entry.version > baseVersion.current && !pendingSave && !local && status !== "syncing") {
      let next = formFromPlain(entry);
      if (entry.is_vault) {
        const p = vault.decrypt(entryId, entry.vault_ciphertext, entry.vault_nonce);
        if (!p) return;
        next = { ...next, title: p.title ?? "", body: p.body ?? emptyDoc(), tags: p.tags,
          letter_recipient_label: p.letter_recipient_label ?? "", transcripts: p.transcripts ?? {} };
      }
      baseVersion.current = entry.version;
      setForm(next);
      setEditorKey((k) => k + 1);
    }
  }, [entry, form, pendingSave, local, engine, entryId, vault]);

  // ---- attachments ----
  const [decrypted, setDecrypted] = useState<Record<string, string>>({});
  useEffect(() => {
    const key = vault.key();
    if (!entry || !key) return;
    for (const a of entry.attachments) {
      if (!a.is_encrypted || !a.url || decrypted[a.id]) continue;
      decryptedObjectUrl(key, a.id, a.url, a.encryption_nonce!, a.mime_type)
        .then((u) => setDecrypted((d) => ({ ...d, [a.id]: u }))).catch(() => {});
    }
  }, [entry, vault, decrypted]);

  useEffect(() => {
    // Previews for files still waiting to upload (Vault ones are decrypted on this device).
    const key = vault.key();
    for (const u of uploads) {
      if (previews[u.id]) continue;
      if (!u.encrypted) setPreviews((p) => ({ ...p, [u.id]: URL.createObjectURL(u.blob) }));
      else if (key && u.nonce) {
        blobBytes(u.blob).then((bytes) => {
          import("@lluvia/vault-crypto").then(({ decryptFile }) => {
            const plain = decryptFile(key, u.id, bytes, u.nonce!);
            setPreviews((p) => ({ ...p, [u.id]: URL.createObjectURL(new Blob([plain as BlobPart], { type: u.mimeType })) }));
          });
        }).catch(() => {});
      }
    }
  }, [uploads, previews, vault]);

  const views = useMemo(() => {
    const m: Record<string, AttachmentView> = {};
    for (const a of entry?.attachments ?? []) {
      if (a.kind !== "photo" && a.kind !== "audio") continue;
      m[a.id] = {
        id: a.id, kind: a.kind, state: a.is_encrypted && !decrypted[a.id] ? "locked" : "uploaded",
        src: a.is_encrypted ? decrypted[a.id] ?? null : a.url,
        durationMs: a.duration_ms, transcript: a.is_encrypted ? form?.transcripts[a.id] ?? null : a.transcript,
        width: a.width, height: a.height,
      };
    }
    for (const u of uploads) {
      m[u.id] = { id: u.id, kind: u.kind, src: previews[u.id] ?? null, state: u.error ? "failed" : "pending",
        error: u.error, durationMs: u.durationMs ?? null, transcript: form?.transcripts[u.id] ?? null };
    }
    return m;
  }, [entry, uploads, previews, decrypted, form?.transcripts]);

  const removeAttachment = useMutation({
    mutationFn: async (id: string) => {
      if (uploads.some((u) => u.id === id)) await engine.removeUpload(id);
      else if (entry?.attachments.some((a) => a.id === id)) await api.journal.removeAttachment(id);
    },
    onSuccess: () => { void loadLocal(); void invalidateJournal(qc); },
    onError: (err) => setMediaError(err instanceof ApiError && err.code === "network_unavailable"
      ? "Removing an uploaded file needs a connection. It's still attached." : journalError(err)),
  });

  const setTranscript = useCallback(async (id: string, text: string) => {
    const f = formRef.current;
    if (!f) return;
    if (f.is_vault) { update({ transcripts: { ...f.transcripts, [id]: text } }); return; }
    if (uploads.some((u) => u.id === id)) {
      setMediaError("Add the transcript after the voice note has uploaded.");
      return;
    }
    try {
      await api.journal.updateAttachment(id, { transcript: text });
      void qc.invalidateQueries({ queryKey: queryKeys.entry(entryId) });
    } catch (err) {
      setMediaError(journalError(err));
    }
  }, [uploads, update, qc, entryId]);

  const addFile = useCallback(async (kind: "photo" | "audio", blob: Blob, mimeType: string,
                                     extra: { durationMs?: number; width?: number; height?: number } = {}) => {
    const f = formRef.current;
    if (!f) return;
    const id = newId();
    let data: Blob = blob, nonce: string | undefined;
    if (f.is_vault) {
      const key = vault.key();
      if (!key) { setMediaError("Unlock your Vault to add files."); return; }
      const enc = encryptFile(key, id, await blobBytes(blob), randomBytes);
      data = new Blob([enc.data as BlobPart], { type: "application/octet-stream" });
      nonce = enc.nonce;
      setPreviews((p) => ({ ...p, [id]: URL.createObjectURL(blob) }));
    }
    await persist();  // the entry must exist (locally) before its files can upload
    await engine.addUpload({ id, entryId, kind, blob: data, mimeType, encrypted: f.is_vault, nonce, ...extra });
    if (editorRef.current) insertAttachment(editorRef.current, id);
    await loadLocal();
  }, [vault, persist, engine, entryId, loadLocal]);

  const onPickPhotos = async (files: FileList | null) => {
    setMediaError(null);
    for (const file of Array.from(files ?? [])) {
      try {
        const p = await preparePhoto(file);
        await addFile("photo", p.blob, p.mimeType, { width: p.width || undefined, height: p.height || undefined });
      } catch (err) {
        setMediaError(err instanceof Error ? err.message : "That photo couldn't be added.");
      }
    }
    if (fileInput.current) fileInput.current.value = "";
  };

  // ---- moods ----
  const addMood = async (c: MoodChoice) => {
    const f = formRef.current;
    if (!f) return;
    await persist();
    await engine.recordMood({ id: newId(), ...c, recorded_at: new Date().toISOString(), local_date: f.entry_date,
      entry_id: entryId });
    await loadLocal();
  };

  // ---- keyboard: save now, full-screen ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); void persist().then(() => engine.flush()); }
      else if (mod && e.shiftKey && e.key.toLowerCase() === "f") { e.preventDefault(); setFullscreen((v) => !v); }
      else if (e.key === "Escape" && fullscreen) setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [persist, engine, fullscreen]);

  const onEditorReady = useCallback((ed: Editor) => { editorRef.current = ed; }, []);

  // ---- render states ----
  if (needsUnlock) return <div className="mx-auto max-w-lg py-10"><VaultUnlock message="This entry is in your Private Vault." /></div>;
  if (entry?.sealed) return <SealedLetter entry={entry} onDeleted={onDeleted} onBack={onBack} />;
  if (notFound && !isNew && local === null) {
    return (
      <div className="card mx-auto mt-10 max-w-md p-8 text-center">
        <p className="text-deep-burgundy">This entry isn&apos;t here any more. It may have been deleted on another device.</p>
        {onBack && <button type="button" className="btn-secondary mt-4" onClick={onBack}>Back to entries</button>}
      </div>
    );
  }
  if (server.isError && !notFound && !form && local === null) {
    return <p role="alert" className="card p-6 text-[#A30E19]">{journalError(server.error, "This entry couldn't be loaded.")}</p>;
  }
  if (!form) return <div className="h-[60vh] animate-pulse rounded-xl bg-white/50" aria-busy="true" />;

  const text = docText(form.body);
  const words = wordCount(`${form.title} ${text}`);
  const status = engine.statusOf(entryId);
  const err = engine.errorOf(entryId);
  const statusText = pendingSave ? "Saving on this device…"
    : status === "syncing" ? "Syncing…"
    : status === "offline" ? "Saved on this device · syncs when you're online"
    : status === "local" ? "Saved on this device"
    : status === "failed" ? `Not synced: ${err ?? "something went wrong"}`
    : entry || status === "synced" ? "Saved" : "Not saved yet";
  const isLetter = LETTER_TYPES.includes(form.entry_type);
  const inline = new Set<string>();
  const walk = (n: { type: string; attrs?: { id?: string }; content?: unknown[] }) => {
    if (n.type === "attachment" && n.attrs?.id) inline.add(n.attrs.id);
    n.content?.forEach((c) => walk(c as never));
  };
  walk(form.body as never);
  const loose = Object.values(views).filter((v) => !inline.has(v.id));
  // A mood can be in both lists for a moment after it syncs: the server's copy wins.
  const serverMoodIds = new Set((entry?.mood_records ?? []).map((m) => m.id));
  const moods = [...(entry?.mood_records ?? []), ...localMoods.filter((m) => !serverMoodIds.has(m.id))];

  return (
    <article aria-label="Diary entry"
      className={fullscreen ? "fixed inset-0 z-50 overflow-y-auto bg-metallic-pearl px-5 py-8 md:px-16" : ""}>
      <div className={`mx-auto ${fullscreen ? "max-w-3xl" : "max-w-4xl"}`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {onBack && !fullscreen && (
              <button type="button" className="btn-ghost !px-2 lg:hidden" onClick={onBack} aria-label="Back to entries">← Entries</button>
            )}
            <span className={`chip ${form.is_vault ? "!bg-deep-burgundy !text-white" : ""}`}>
              {form.is_vault && <Icons.lock className="h-3 w-3" />}{form.is_vault ? "Private Vault" : "Journal"}
            </span>
            <span role="status" aria-live="polite" className={`text-xs ${status === "failed" ? "text-[#A30E19]" : "text-muted-rose"}`}>
              {statusText}
            </span>
            {status === "failed" && (
              <button type="button" className="text-xs font-medium text-metallic-crimson underline" onClick={() => engine.retry(entryId)}>Retry</button>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button type="button" className="btn-ghost !px-2.5" aria-pressed={form.is_favourite}
              onClick={() => update({ is_favourite: !form.is_favourite })}
              aria-label={form.is_favourite ? "Remove from favourites" : "Add to favourites"}>
              <Icons.star className={`h-4 w-4 ${form.is_favourite ? "fill-metallic-crimson text-metallic-crimson" : ""}`} />
            </button>
            <button type="button" className="btn-ghost !px-2.5 text-xs" aria-pressed={form.is_pinned}
              onClick={() => update({ is_pinned: !form.is_pinned })}>{form.is_pinned ? "Pinned" : "Pin"}</button>
            <button type="button" className="btn-ghost !px-2.5 text-xs" onClick={() => setFullscreen((v) => !v)}
              title="Full screen (Ctrl+Shift+F)" aria-pressed={fullscreen}>{fullscreen ? "Exit full screen" : "Full screen"}</button>
            <button type="button" className="btn-ghost !px-2.5" aria-label="Delete entry" onClick={() => {
              setDerived(0); setDeleteDerived(false); setDeleteError(null); setConfirmDelete(true);
              if (entry) api.memories.derivedFrom(entryId).then((d) => setDerived(d.memories)).catch(() => setDerived(0));
            }}>
              <Icons.trash className="h-4 w-4" />
            </button>
          </div>
        </div>

        {notice && (
          <div role="alert" className="mb-4 rounded-lg border border-metallic-rose-gold/40 bg-soft-blush/70 px-4 py-3 text-sm text-deep-burgundy">
            {notice.text}{" "}
            {notice.copyId && <button type="button" className="font-medium underline" onClick={() => onOpen(notice.copyId!)}>Open your copy</button>}
            <button type="button" className="ml-3 text-muted-rose" onClick={() => setNotice(null)}>Dismiss</button>
          </div>
        )}

        <label htmlFor="entry-title" className="sr-only">Title</label>
        <input id="entry-title" value={form.title} maxLength={200} placeholder="Untitled"
          onChange={(e) => update({ title: e.target.value })}
          className="w-full bg-transparent font-display text-3xl text-deep-burgundy placeholder:text-muted-rose/40 focus:outline-none md:text-4xl" />

        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2 text-muted-rose">
            <span className="sr-only">Date</span>
            <input type="date" className="input-sm" value={form.entry_date} max="2100-12-31" min="1900-01-01"
              onChange={(e) => e.target.value && update({ entry_date: e.target.value })} />
          </label>
          <label className="flex items-center gap-2">
            <span className="sr-only">Entry type</span>
            <select className="input-sm" value={form.entry_type}
              onChange={(e) => update({ entry_type: e.target.value as EntryType })}>
              {ENTRY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </label>
          {notebooks.data && notebooks.data.length > 1 && (
            <label className="flex items-center gap-2">
              <span className="sr-only">Journal</span>
              <select className="input-sm" value={form.journal_id ?? ""} onChange={(e) => update({ journal_id: e.target.value || null })}>
                {notebooks.data.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
              </select>
            </label>
          )}
        </div>

        {isLetter && (
          <div className="mt-4 space-y-3 rounded-xl border border-muted-rose/15 bg-white/70 p-4">
            {form.entry_type !== "future_letter" && (
              <div>
                <label htmlFor="letter-to" className="label">To</label>
                <input id="letter-to" className="input-sm w-full max-w-sm" maxLength={80} value={form.letter_recipient_label}
                  placeholder="Who is this for?" onChange={(e) => update({ letter_recipient_label: e.target.value })} />
              </div>
            )}
            <p className="text-sm text-muted-rose">
              {form.entry_type === "unsent_letter" ? "Unsent letters stay in your journal. LLUVIA never sends them to anyone."
                : form.entry_type === "private_letter" ? "A letter just for you to keep."
                : "Write to your future self, then seal it. Until the date you choose, LLUVIA won't show it — not even to you."}
            </p>
            {form.entry_type === "future_letter" && (
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label htmlFor="unlock-at" className="label">Opens on</label>
                  <input id="unlock-at" type="datetime-local" className="input-sm" value={toLocalInput(unlockInput)}
                    onChange={(e) => setUnlockInput(e.target.value ? new Date(e.target.value).toISOString() : null)} />
                </div>
                <button type="button" className="btn-primary !py-2" disabled={!unlockInput || new Date(unlockInput).getTime() <= Date.now() + 5 * 60_000}
                  onClick={() => setConfirmSeal(true)}>Seal letter</button>
              </div>
            )}
          </div>
        )}

        <div className="mt-6">
          <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" aria-hidden tabIndex={-1}
            onChange={(e) => void onPickPhotos(e.target.files)} />
          <RichEditor key={editorKey} initial={form.body} label="Entry text" onReady={onEditorReady}
            placeholder={ENTRY_TYPES.find((t) => t.value === form.entry_type)?.hint + "…"}
            onChange={(body) => update({ body })}
            onAddPhoto={() => fileInput.current?.click()} onRecord={() => setRecording(true)}
            attachments={{ get: (id) => views[id], remove: (id) => removeAttachment.mutate(id), setTranscript, editable: true }} />
          {mediaError && <p role="alert" className="mt-3 text-sm text-[#A30E19]">{mediaError}</p>}
          {loose.length > 0 && (
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {loose.map((v) => (
                <AttachmentCard key={v.id} view={v} editable onRemove={() => removeAttachment.mutate(v.id)}
                  onTranscript={(t) => void setTranscript(v.id, t)} />
              ))}
            </div>
          )}
        </div>

        <p className="mt-6 text-xs text-muted-rose">
          {words} {words === 1 ? "word" : "words"} · {readingMinutes(words)} min read
        </p>

        <section aria-labelledby="mood-h" className="mt-8 rounded-xl border border-muted-rose/15 bg-white/70 p-5">
          <h3 id="mood-h" className="sr-only">Mood</h3>
          {moods.length > 0 && (
            <ul className="mb-4 flex flex-wrap gap-2" aria-label="Moods recorded with this entry">
              {moods.map((m) => (
                <li key={m.id} className="chip">
                  <span aria-hidden>{moodInfo(m.mood).emoji}</span>
                  {m.custom_label ?? moodInfo(m.mood).label}{m.intensity ? ` · ${m.intensity}/5` : ""}
                </li>
              ))}
            </ul>
          )}
          <MoodPicker onSave={(c) => void addMood(c)} idPrefix={`mood-${entryId.slice(0, 6)}`} />
        </section>

        {!isLetter && (
          <EntryAI entryId={entryId} isVault={form.is_vault} aiAllowed={form.ai_allowed} onServer={Boolean(entry)}
            entryDate={form.entry_date}
            getText={() => docText(formRef.current?.body)}
            getSelection={() => {
              const ed = editorRef.current;
              if (!ed) return "";
              const { from, to } = ed.state.selection;
              return from === to ? "" : ed.state.doc.textBetween(from, to, "\n").trim();
            }}
            flush={async () => { await persist(); await engine.flush(); }} />
        )}

        <details className="mt-6 rounded-xl border border-muted-rose/15 bg-white/70 p-5">
          <summary className="cursor-pointer font-medium text-deep-burgundy">Tags, category and privacy</summary>
          <div className="mt-4 space-y-4">
            <div>
              <label htmlFor="entry-tags" className="label">Tags</label>
              <input id="entry-tags" className="input-sm w-full" defaultValue={form.tags.join(", ")} key={`tags-${editorKey}`}
                placeholder="family, travel" onBlur={(e) => update({ tags: parseTags(e.target.value).slice(0, 30) })} />
              <p className="mt-1 text-xs text-muted-rose">Separate with commas.</p>
            </div>
            {!form.is_vault && (
              <CategoryField value={form.category_id} categories={categories.data ?? []}
                onChange={(id) => update({ category_id: id })} />
            )}
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 accent-[#C9184A]" checked={form.exclude_from_resurfacing}
                onChange={(e) => update({ exclude_from_resurfacing: e.target.checked })} />
              <span>Never show this entry in &ldquo;On This Day&rdquo;</span>
            </label>
            {!form.is_vault && (
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1 accent-[#C9184A]" checked={form.ai_allowed}
                  disabled={!prefs.data?.journal_ai_enabled && !form.ai_allowed}
                  onChange={(e) => update({ ai_allowed: e.target.checked })} />
                <span>
                  AI may read this entry
                  <span className="block text-xs text-muted-rose">
                    Off by default. When on, Journal AI (summaries, reflections, search by meaning) and Muse may read
                    it. Turning it off removes it from AI search.
                    {!prefs.data?.journal_ai_enabled && " Turn on Journal AI in Settings first."}
                  </span>
                </span>
              </label>
            )}
            {form.is_vault ? (
              <p className="text-xs text-muted-rose">
                Encrypted on this device before upload. LLUVIA&apos;s servers see only the date, type, favourite/pin flags, a
                letter&apos;s opening date and file sizes — never the words, title, tags, photos or voice notes.
              </p>
            ) : (
              <p className="text-xs text-muted-rose">
                Protected by your account, encryption in transit and at rest. Standard entries aren&apos;t end-to-end encrypted —
                use the Private Vault for that.
              </p>
            )}
          </div>
        </details>
      </div>

      <VoiceRecorder open={recording} onClose={() => setRecording(false)}
        onAdd={(blob, ms, type) => void addFile("audio", blob, type, { durationMs: ms })} />
      <ConfirmDialog open={confirmDelete} title="Delete this entry?" danger confirmLabel="Delete" busy={deleting}
        body={<>
          Its words, photos and voice notes are removed from your journal on every device. This can&apos;t be undone.
          {derived > 0 && (
            <label className="mt-3 flex items-start gap-2">
              <input type="checkbox" className="mt-1 accent-[#C9184A]" checked={deleteDerived} onChange={(e) => setDeleteDerived(e.target.checked)} />
              <span>Also delete the {derived === 1 ? "memory" : `${derived} memories`} you kept from it
                <span className="block text-muted-rose">Otherwise {derived === 1 ? "it stays" : "they stay"} in Memories, noted as coming from a deleted entry.</span></span>
            </label>
          )}
          {deleteError && <span role="alert" className="mt-2 block text-[#A30E19]">{deleteError}</span>}
        </>}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          if (deleteDerived && derived > 0) {
            setDeleting(true);
            try {
              const kept = await api.memories.list({ source_entry: entryId, limit: 100 });
              for (const m of kept.items) await api.memories.remove(m.id);
              void invalidateIntelligence(qc);
            } catch (e) {
              setDeleteError(errorMessage(e, "Those memories couldn't be deleted, so nothing was deleted. Try again when you're online."));
              setDeleting(false);
              return;
            }
            setDeleting(false);
          }
          clearTimeout(timer.current);
          setConfirmDelete(false);
          await engine.deleteEntry(entryId, Boolean(entry) || (local?.baseVersion ?? null) !== null);
          void invalidateJournal(qc);
          onDeleted();
        }} />
      <ConfirmDialog open={confirmSeal} title="Seal this letter?" confirmLabel="Seal letter"
        body={<>It will be hidden until {unlockInput ? new Date(unlockInput).toLocaleString() : ""}. You won&apos;t be able
          to read or change it before then (you can still delete it). This is enforced by LLUVIA&apos;s servers rather than by
          separate encryption, and a full account data export includes it.</>}
        onCancel={() => setConfirmSeal(false)}
        onConfirm={() => {
          setConfirmSeal(false);
          if (formRef.current) formRef.current = { ...formRef.current, unlock_at: unlockInput };
          update({ unlock_at: unlockInput });
          void persist().then(() => engine.flush());
        }} />
    </article>
  );
}

function CategoryField({ value, categories, onChange }: {
  value: string | null; categories: { id: string; name: string }[]; onChange: (id: string | null) => void;
}) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: api.journal.createCategory,
    onSuccess: (c) => { void qc.invalidateQueries({ queryKey: queryKeys.categories }); onChange(c.id); setAdding(false); setName(""); },
  });
  return (
    <div>
      <label htmlFor="entry-category" className="label">Category</label>
      <div className="flex flex-wrap gap-2">
        <select id="entry-category" className="input-sm" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">None</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {adding ? (
          <>
            <label htmlFor="new-category" className="sr-only">New category name</label>
            <input id="new-category" className="input-sm" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            <button type="button" className="btn-ghost" disabled={!name.trim() || create.isPending}
              onClick={() => create.mutate(name.trim())}>Add</button>
          </>
        ) : (
          <button type="button" className="btn-ghost" onClick={() => setAdding(true)}>+ New category</button>
        )}
      </div>
      {create.error && <p role="alert" className="mt-1 text-sm text-[#A30E19]">{journalError(create.error)}</p>}
    </div>
  );
}

function SealedLetter({ entry, onDeleted, onBack }: { entry: Entry; onDeleted: () => void; onBack?: () => void }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const opens = entry.unlock_at ? new Date(entry.unlock_at) : null;
  return (
    <div className="mx-auto max-w-lg py-10 text-center">
      {onBack && <button type="button" className="btn-ghost mb-4 lg:hidden" onClick={onBack}>← Entries</button>}
      <div className="card p-10">
        <div aria-hidden className="text-5xl">✉️</div>
        <h2 className="mt-4 font-display text-3xl text-deep-burgundy">A sealed letter</h2>
        <p className="mt-3 text-charcoal/80">
          Written {new Date(entry.created_at).toLocaleDateString()} · opens {opens?.toLocaleString() ?? "later"}.
        </p>
        <p className="mt-2 text-sm text-muted-rose">
          LLUVIA keeps it closed until then. It still contains {entry.attachment_count} {entry.attachment_count === 1 ? "file" : "files"}.
        </p>
        <button type="button" className="btn-danger mt-6" onClick={() => setConfirm(true)}>Delete letter</button>
      </div>
      <ConfirmDialog open={confirm} title="Delete this letter unread?" danger confirmLabel="Delete"
        body="It will be removed without being opened. This can't be undone." onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          await journalSync().deleteEntry(entry.id, true);
          void invalidateJournal(qc);
          onDeleted();
        }} />
    </div>
  );
}
