/**
 * One diary entry on the phone (spec §13, §16). Every change is saved to this phone first (encrypted
 * outbox) and synced by the journal sync engine. The server version the editor loaded is pinned, so a
 * change made on another device is never overwritten: both versions are kept.
 */
import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  ActivityIndicator, Alert, AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ApiError } from "@lluvia/api-client";
import type { Entry, EntryType, MoodRecord } from "@lluvia/contracts";
import { Banner, Chip, DateFields, ScreenHeader, formStyles } from "@/components/form";
import { AttachmentCard, type AttachmentView } from "@/components/journal/Attachment";
import { BlockEditor } from "@/components/journal/BlockEditor";
import { MoodPicker, type MoodChoice } from "@/components/journal/MoodPicker";
import { VaultUnlock } from "@/components/journal/VaultUnlock";
import { VoiceRecorder } from "@/components/journal/VoiceRecorder";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { errorMessage } from "@/lib/circle";
import { api } from "@/lib/api";
import { type Block, blockKey, blocksText, blocksToDoc, docToBlocks, emptyBlock } from "@/lib/blocks";
import { ENTRY_TYPES, LETTER_TYPES, isoDate, journalError, moodInfo, newId, parseIso, wordCount } from "@/lib/journal";
import { JournalGate } from "@/lib/journalLock";
import { decryptedFileUri, decryptedLocalUri, encryptForVault, stageFile } from "@/lib/journalMedia";
import { journalSync, type LocalEntry, type LocalFields, type LocalUpload } from "@/lib/journalSync";
import { invalidateIntelligence, invalidateJournal, keys, useEntry, usePreferences } from "@/lib/queries";
import { theme } from "@/lib/theme";
import { useVault } from "@/lib/vault";

const PHOTO_MAX = 25 * 1024 * 1024;

interface Form {
  title: string;
  blocks: Block[];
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

type Plain = Pick<Entry, "entry_type" | "entry_date" | "journal_id" | "is_favourite" | "is_pinned" | "unlock_at"
  | "exclude_from_resurfacing"> & Partial<Entry>;

function formFromPlain(e: Plain): Form {
  return {
    title: e.title ?? "", blocks: docToBlocks(e.body), entry_type: e.entry_type, entry_date: e.entry_date,
    journal_id: e.journal_id, category_id: e.category_id ?? null, tags: e.tags ?? [], is_favourite: e.is_favourite,
    is_pinned: e.is_pinned, letter_recipient_label: e.letter_recipient_label ?? "", unlock_at: e.unlock_at ?? null,
    exclude_from_resurfacing: e.exclude_from_resurfacing, ai_allowed: e.ai_allowed ?? false, is_vault: Boolean(e.is_vault),
    transcripts: {},
  };
}

const parseTags = (s: string) =>
  Array.from(new Set(s.split(",").map((t) => t.trim().replace(/^#/, "").slice(0, 40)).filter(Boolean)));

const addMonths = (n: number) => { const d = new Date(); d.setMonth(d.getMonth() + n); d.setHours(9, 0, 0, 0); return d; };
const SEAL_PRESETS = [
  { label: "1 month", at: () => addMonths(1) },
  { label: "6 months", at: () => addMonths(6) },
  { label: "1 year", at: () => addMonths(12) },
  { label: "5 years", at: () => addMonths(60) },
];

function EntryScreen() {
  const params = useLocalSearchParams<{ id: string; new?: string; date?: string; type?: string; vault?: string }>();
  const entryId = params.id;
  const isNew = params.new === "1";
  const router = useRouter();
  const qc = useQueryClient();
  const vault = useVault();
  const prefs = usePreferences();
  const engine = journalSync();
  useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const server = useEntry(entryId);

  const [form, setForm] = useState<Form | null>(null);
  const [local, setLocal] = useState<LocalEntry | null | undefined>(undefined);
  const [uploads, setUploads] = useState<LocalUpload[]>([]);
  const [localMoods, setLocalMoods] = useState<MoodRecord[]>([]);
  const [pendingSave, setPendingSave] = useState(false);
  const [notice, setNotice] = useState<{ text: string; copyId?: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [files, setFiles] = useState<Record<string, string>>({});
  const [sealDraft, setSealDraft] = useState({ day: "", month: "", year: "" });
  const [dateDraft, setDateDraft] = useState<{ day: string; month: string; year: string } | null>(null);
  const [tagsText, setTagsText] = useState<string | null>(null);
  const baseVersion = useRef<number | null>(null);
  const formRef = useRef<Form | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  formRef.current = form;

  const defaults = useMemo(() => ({
    entry_type: (ENTRY_TYPES.some((t) => t.value === params.type) ? params.type : "daily") as EntryType,
    entry_date: params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : isoDate(new Date()),
    vault: params.vault === "1",
  }), [params.type, params.date, params.vault]);

  const notFound = server.error instanceof ApiError && server.error.status === 404;
  const entry = server.data;

  const loadLocal = useCallback(async () => {
    const [rec, ups, moods] = await Promise.all([engine.localEntry(entryId), engine.localUploads(entryId), engine.localMoods()]);
    setLocal(rec ?? null);
    setUploads(ups);
    setLocalMoods(moods.filter((m) => m.body.entry_id === entryId).map((m) => ({
      id: m.id, mood: m.body.mood, custom_label: m.body.custom_label ?? null, intensity: m.body.intensity ?? null,
      note: m.body.note ?? null, recorded_at: m.body.recorded_at, local_date: m.body.local_date ?? "", entry_id: entryId, version: 0,
    })));
    return rec;
  }, [engine, entryId]);
  useEffect(() => { void loadLocal(); }, [loadLocal]);

  // ---- initialise once: unsynced edits on this phone win, then the server copy, then new-entry defaults ----
  const vaultEntry = local?.fields.is_vault ?? entry?.is_vault ?? (isNew && defaults.vault);
  const needsUnlock = Boolean(vaultEntry) && !vault.unlocked;
  useEffect(() => {
    if (form || local === undefined || needsUnlock) return;
    const decrypted = (base: Form, id: string, c: string | null | undefined, n: string | null | undefined): Form | null => {
      const p = vault.decrypt(id, c ?? null, n ?? null);
      if (!p) return null;
      return { ...base, title: p.title ?? "", blocks: docToBlocks(p.body), tags: p.tags,
        letter_recipient_label: p.letter_recipient_label ?? "", transcripts: p.transcripts ?? {} };
    };
    if (local && !local.deleted) {
      const f = local.fields;
      let base: Form | null = formFromPlain({ ...f, journal_id: f.journal_id ?? null, entry_type: f.entry_type ?? "daily",
        is_favourite: !!f.is_favourite, is_pinned: !!f.is_pinned, unlock_at: f.unlock_at ?? null,
        exclude_from_resurfacing: !!f.exclude_from_resurfacing, is_vault: !!f.is_vault } as Plain);
      if (f.is_vault) base = decrypted(base, entryId, f.vault_ciphertext, f.vault_nonce);
      if (!base) return;
      baseVersion.current = local.baseVersion;
      setForm(base);
      return;
    }
    if (server.isLoading) return;
    if (entry && !entry.sealed) {
      let base: Form | null = formFromPlain(entry);
      if (entry.is_vault) base = decrypted(base, entryId, entry.vault_ciphertext, entry.vault_nonce);
      if (!base) return;
      baseVersion.current = entry.version;
      setForm(base);
    } else if ((notFound || (server.isError && !entry)) && isNew) {
      // A new entry: also works offline (the server lookup simply fails).
      baseVersion.current = null;
      setForm({ ...formFromPlain({ entry_type: defaults.entry_type, entry_date: defaults.entry_date, journal_id: null,
        is_favourite: false, is_pinned: false, unlock_at: null, exclude_from_resurfacing: false }), is_vault: defaults.vault });
    }
  }, [form, local, needsUnlock, server.isLoading, server.isError, entry, notFound, isNew, defaults, vault, entryId]);

  // ---- saving ----
  const toFields = useCallback((f: Form): LocalFields => {
    const isLetter = LETTER_TYPES.includes(f.entry_type);
    const body = blocksToDoc(f.blocks);
    const common = { entry_type: f.entry_type, entry_date: f.entry_date, journal_id: f.journal_id, is_favourite: f.is_favourite,
      is_pinned: f.is_pinned, unlock_at: f.entry_type === "future_letter" ? f.unlock_at : null,
      exclude_from_resurfacing: f.exclude_from_resurfacing };
    const recipient = isLetter ? f.letter_recipient_label.trim() || null : null;
    if (f.is_vault) {
      const enc = vault.encrypt(entryId, { v: 1, title: f.title.trim() || null, body, tags: f.tags,
        letter_recipient_label: recipient, transcripts: f.transcripts });
      return { ...common, is_vault: true, vault_key_id: vault.status?.key_id ?? null, ...enc };
    }
    return { ...common, title: f.title.trim() || null, body, category_id: f.category_id, tags: f.tags,
      letter_recipient_label: recipient, ai_allowed: f.ai_allowed };
  }, [vault, entryId]);

  const persist = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const f = formRef.current;
    if (!f || (f.is_vault && !vault.key())) return;
    setPendingSave(false);
    // Encrypted synchronously here (before any await), so this also works from the Vault's before-lock hook.
    const fields = toFields(f);
    await engine.saveEntry(entryId, fields, baseVersion.current);
    await loadLocal();
  }, [engine, entryId, toFields, vault, loadLocal]);

  const update = useCallback((patch: Partial<Form>) => {
    setForm((f) => (f ? { ...f, ...patch } : f));
    if (formRef.current) formRef.current = { ...formRef.current, ...patch };
    setPendingSave(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void persist(), 700);
  }, [persist]);

  // Save on leave, when the app goes to the background, and right before the Vault locks.
  useEffect(() => {
    const flushNow = () => { if (timer.current) void persist(); };
    const sub = AppState.addEventListener("change", (s) => { if (s !== "active") flushNow(); });
    const off = vault.onBeforeLock(flushNow);
    return () => { sub.remove(); off(); flushNow(); };
  }, [persist, vault]);

  // A Vault entry's words leave memory when the Vault locks.
  useEffect(() => {
    if (!vault.unlocked && formRef.current?.is_vault) { setForm(null); setFiles({}); }
  }, [vault.unlocked]);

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
      void qc.invalidateQueries({ queryKey: keys.entry(entryId) }).then(loadLocal);
    } else if ((e.type === "uploaded" && e.entryId === entryId) || e.type === "changed") {
      void loadLocal();
    }
  }), [engine, entryId, qc, loadLocal]);

  // Live update: another device saved a newer version and nothing on this phone is waiting.
  useEffect(() => {
    if (!entry || !form || entry.sealed || baseVersion.current === null) return;
    if (entry.version > baseVersion.current && !pendingSave && !local && engine.statusOf(entryId) !== "syncing") {
      let next: Form | null = formFromPlain(entry);
      if (entry.is_vault) {
        const p = vault.decrypt(entryId, entry.vault_ciphertext, entry.vault_nonce);
        if (!p) return;
        next = { ...next, title: p.title ?? "", blocks: docToBlocks(p.body), tags: p.tags,
          letter_recipient_label: p.letter_recipient_label ?? "", transcripts: p.transcripts ?? {} };
      }
      baseVersion.current = entry.version;
      setForm(next);
      setTagsText(null);
      setDateDraft(null);
    }
  }, [entry, form, pendingSave, local, engine, entryId, vault]);

  // ---- attachments ----
  useEffect(() => {
    const key = vault.key();
    for (const a of entry?.attachments ?? []) {
      if (!a.is_encrypted || !a.url || !key || files[a.id]) continue;
      decryptedFileUri(key, a.id, a.url, a.encryption_nonce!)
        .then((uri) => setFiles((m) => ({ ...m, [a.id]: uri }))).catch(() => {});
    }
    for (const u of uploads) {
      if (files[u.id]) continue;
      if (!u.encrypted) setFiles((m) => ({ ...m, [u.id]: u.path }));
      else if (key && u.nonce) {
        decryptedLocalUri(key, u.id, u.path, u.nonce).then((uri) => setFiles((m) => ({ ...m, [u.id]: uri }))).catch(() => {});
      }
    }
  }, [entry, uploads, vault, vault.unlocked, files]);

  const views = useMemo(() => {
    const m: Record<string, AttachmentView> = {};
    for (const a of entry?.attachments ?? []) {
      if (a.kind !== "photo" && a.kind !== "audio") continue;
      m[a.id] = { id: a.id, kind: a.kind, state: a.is_encrypted && !files[a.id] ? "locked" : "uploaded",
        uri: a.is_encrypted ? files[a.id] ?? null : a.url, durationMs: a.duration_ms, width: a.width, height: a.height };
    }
    for (const u of uploads) {
      m[u.id] = { id: u.id, kind: u.kind, uri: files[u.id] ?? null, state: u.error ? "failed" : "pending", error: u.error,
        durationMs: u.durationMs ?? null, width: u.width, height: u.height };
    }
    return m;
  }, [entry, uploads, files]);

  const removeAttachment = useMutation({
    mutationFn: async (id: string) => {
      if (uploads.some((u) => u.id === id)) await engine.removeUpload(id);
      else if (entry?.attachments.some((a) => a.id === id)) await api.journal.removeAttachment(id);
    },
    onSuccess: () => { void loadLocal(); void invalidateJournal(qc); },
    onError: (err) => setMediaError(err instanceof ApiError && err.code === "network_unavailable"
      ? "Removing an uploaded file needs a connection. It's still attached." : journalError(err)),
  });

  const addFile = useCallback(async (kind: "photo" | "audio", uri: string, mimeType: string,
                                     extra: { durationMs?: number; width?: number; height?: number } = {}) => {
    const f = formRef.current;
    if (!f) return;
    const id = newId();
    let source, nonce: string | undefined;
    if (f.is_vault) {
      const key = vault.key();
      if (!key) { setMediaError("Unlock your Vault to add files."); return; }
      ({ file: source, nonce } = await encryptForVault(key, id, uri));
    } else {
      source = await stageFile(uri, id);
    }
    await persist();  // the entry must exist on this phone before its files can upload
    await engine.addUpload({ id, entryId, kind, source, mimeType, encrypted: f.is_vault, nonce, ...extra });
    const cur = formRef.current ?? f;
    const last = cur.blocks[cur.blocks.length - 1];
    const trailingEmpty = last && last.kind === "paragraph" && !last.text;
    const head = trailingEmpty ? cur.blocks.slice(0, -1) : cur.blocks;
    update({ blocks: [...head, { key: blockKey(), kind: "attachment", id }, emptyBlock()] });
    await loadLocal();
  }, [vault, persist, engine, entryId, update, loadLocal]);

  const addPhotos = async (camera: boolean) => {
    setMediaError(null);
    try {
      if (camera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) { setMediaError("LLUVIA needs camera access to take a photo. You can allow it in your phone's Settings."); return; }
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.85, exif: false };
      const res = camera ? await ImagePicker.launchCameraAsync(opts)
        : await ImagePicker.launchImageLibraryAsync({ ...opts, allowsMultipleSelection: true, selectionLimit: 10 });
      if (res.canceled) return;
      setAdding(true);
      for (const a of res.assets) {
        if (a.fileSize && a.fileSize > PHOTO_MAX) { setMediaError("A photo over 25 MB was skipped."); continue; }
        await addFile("photo", a.uri, a.mimeType ?? "image/jpeg", { width: a.width || undefined, height: a.height || undefined });
      }
    } catch (err) {
      setMediaError(journalError(err, "That photo couldn't be added."));
    } finally {
      setAdding(false);
    }
  };

  // ---- moods ----
  const addMood = async (c: MoodChoice) => {
    const f = formRef.current;
    if (!f) return;
    await persist();
    await engine.recordMood({ id: newId(), ...c, recorded_at: new Date().toISOString(), local_date: f.entry_date, entry_id: entryId });
    await loadLocal();
  };

  const doDelete = async (withMemories: boolean) => {
    if (withMemories) {
      try {
        const kept = await api.memories.list({ source_entry: entryId, limit: 100 });
        for (const m of kept.items) await api.memories.remove(m.id);
        void invalidateIntelligence(qc);
      } catch (e) {
        Alert.alert("Nothing was deleted", errorMessage(e, "Those memories couldn't be deleted. Try again when you're online.") ?? "");
        return;
      }
    }
    clearTimeout(timer.current);
    timer.current = undefined;
    await engine.deleteEntry(entryId, Boolean(entry) || (local?.baseVersion ?? null) !== null);
    void invalidateJournal(qc);
    router.back();
  };
  const confirmDelete = async () => {
    let derived = 0;
    if (entry) { try { derived = (await api.memories.derivedFrom(entryId)).memories; } catch { derived = 0; } }
    const base = "Its words, photos and voice notes are removed from your journal on every device. This can't be undone.";
    if (derived === 0) {
      Alert.alert("Delete this entry?", base, [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => void doDelete(false) },
      ]);
      return;
    }
    const what = derived === 1 ? "1 memory" : `${derived} memories`;
    Alert.alert("Delete this entry?", `${base}\n\nYou kept ${what} from it. Keep ${derived === 1 ? "it" : "them"} in Memories, or delete ${derived === 1 ? "it" : "them"} too?`, [
      { text: "Cancel", style: "cancel" },
      { text: `Delete entry, keep ${what}`, onPress: () => void doDelete(false) },
      { text: "Delete both", style: "destructive", onPress: () => void doDelete(true) },
    ]);
  };

  const seal = (at: Date) => {
    if (at.getTime() <= Date.now() + 5 * 60_000) { Alert.alert("Choose a later date", "A letter must stay sealed for a while."); return; }
    Alert.alert("Seal this letter?",
      `It will be hidden until ${at.toLocaleString()}. You won't be able to read or change it before then (you can still delete it). `
      + "This is enforced by LLUVIA's servers rather than by separate encryption, and a full account data export includes it.", [
        { text: "Cancel", style: "cancel" },
        { text: "Seal letter", onPress: () => {
          update({ unlock_at: at.toISOString() });
          void persist().then(() => engine.flush());
        } },
      ]);
  };

  // ---- render states ----
  if (needsUnlock) {
    return (
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
        <ScreenHeader title="Private Vault" />
        <VaultUnlock message="This entry is in your Private Vault." />
      </ScrollView>
    );
  }
  if (entry?.sealed) return <SealedLetter entry={entry} onDeleted={() => router.back()} />;
  if (notFound && !isNew && local === null) {
    return (
      <View style={{ padding: 20, gap: 16 }}>
        <ScreenHeader title="Entry" />
        <Card><Text style={formStyles.body}>This entry isn&apos;t here any more. It may have been deleted on another device.</Text></Card>
      </View>
    );
  }
  if (server.isError && !notFound && !form && local === null && !isNew) {
    return (
      <View style={{ padding: 20, gap: 16 }}>
        <ScreenHeader title="Entry" />
        <Banner tone="error" text={journalError(server.error, "This entry couldn't be loaded.")} />
      </View>
    );
  }
  if (!form) {
    return (
      <View style={{ flex: 1 }}>
        <ScreenHeader title="" />
        {notice && <View style={{ paddingHorizontal: 20 }}><Banner text={notice.text} /></View>}
        <ActivityIndicator color={theme.colors.metallicCrimson} style={{ marginTop: 40 }} />
      </View>
    );
  }

  const words = wordCount(`${form.title} ${blocksText(form.blocks)}`);
  const status = engine.statusOf(entryId);
  const err = engine.errorOf(entryId);
  const statusText = pendingSave ? "Saving on this phone…"
    : status === "syncing" ? "Syncing…"
    : status === "offline" ? "Saved on this phone · syncs when you're online"
    : status === "local" ? "Saved on this phone"
    : status === "failed" ? `Not synced: ${err ?? "something went wrong"}`
    : entry || status === "synced" ? "Saved" : "Not saved yet";
  const isLetter = LETTER_TYPES.includes(form.entry_type);
  const serverMoodIds = new Set((entry?.mood_records ?? []).map((m) => m.id));
  const moods = [...(entry?.mood_records ?? []), ...localMoods.filter((m) => !serverMoodIds.has(m.id))];
  const inline = new Set(form.blocks.flatMap((b) => (b.kind === "attachment" ? [b.id] : [])));
  const loose = Object.values(views).filter((v) => !inline.has(v.id));
  const entryDate = parseIso(form.entry_date);
  const dateValue = dateDraft ?? { day: String(entryDate.getDate()), month: String(entryDate.getMonth() + 1), year: String(entryDate.getFullYear()) };

  const header = (
    <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
      <Pressable onPress={() => update({ is_favourite: !form.is_favourite })} hitSlop={8} accessibilityRole="button"
        accessibilityState={{ selected: form.is_favourite }}
        accessibilityLabel={form.is_favourite ? "Remove from favourites" : "Add to favourites"}>
        <Ionicons name={form.is_favourite ? "star" : "star-outline"} size={23} color={theme.colors.metallicCrimson} />
      </Pressable>
      <Pressable onPress={() => update({ is_pinned: !form.is_pinned })} hitSlop={8} accessibilityRole="button"
        accessibilityState={{ selected: form.is_pinned }} accessibilityLabel={form.is_pinned ? "Unpin" : "Pin to top"}>
        <Ionicons name={form.is_pinned ? "pin" : "pin-outline"} size={22} color={theme.colors.metallicCrimson} />
      </Pressable>
      <Pressable onPress={confirmDelete} hitSlop={8} accessibilityRole="button" accessibilityLabel="Delete entry">
        <Ionicons name="trash-outline" size={22} color="#A30E19" />
      </Pressable>
    </View>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScreenHeader title={form.is_vault ? "Private Vault" : "Entry"} right={header} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 60, gap: 16 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {form.is_vault && (
            <View style={styles.vaultChip}><Ionicons name="lock-closed" size={12} color="#fff" /><Text style={styles.vaultText}>Encrypted on your devices</Text></View>
          )}
          <Text style={[formStyles.muted, { fontSize: 13 }, status === "failed" && { color: "#A30E19" }]} accessibilityLiveRegion="polite">
            {statusText}
          </Text>
          {status === "failed" && (
            <Pressable onPress={() => engine.retry(entryId)} accessibilityRole="button" hitSlop={8}>
              <Text style={[formStyles.link, { fontSize: 13 }]}>Retry</Text>
            </Pressable>
          )}
        </View>

        {notice && (
          <View style={{ gap: 6 }}>
            <Banner text={notice.text} />
            <View style={{ flexDirection: "row", gap: 16 }}>
              {notice.copyId && (
                <Pressable onPress={() => router.replace({ pathname: "/journal/[id]", params: { id: notice.copyId! } })} accessibilityRole="button">
                  <Text style={formStyles.link}>Open your copy</Text>
                </Pressable>
              )}
              <Pressable onPress={() => setNotice(null)} accessibilityRole="button"><Text style={formStyles.muted}>Dismiss</Text></Pressable>
            </View>
          </View>
        )}

        <TextInput value={form.title} onChangeText={(title) => update({ title })} placeholder="Untitled" maxLength={200}
          placeholderTextColor="rgba(121,81,94,0.4)" accessibilityLabel="Title" style={styles.title} multiline />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} accessibilityLabel="Entry type">
          {ENTRY_TYPES.map((t) => (
            <Chip key={t.value} label={t.label} selected={form.entry_type === t.value}
              onPress={() => update({ entry_type: t.value })} />
          ))}
        </ScrollView>

        <DateFields label="Date" yearOptional={false} value={dateValue} onChange={(v) => {
          setDateDraft(v);
          const d = new Date(Number(v.year), Number(v.month) - 1, Number(v.day));
          if (v.year.length === 4 && d.getDate() === Number(v.day) && d.getMonth() === Number(v.month) - 1 && d.getFullYear() >= 1900
            && d.getFullYear() <= 2100) {
            update({ entry_date: isoDate(d) });
          }
        }} />

        {isLetter && (
          <Card style={{ gap: 10 }}>
            {form.entry_type !== "future_letter" && (
              <View style={{ gap: 6 }}>
                <Text style={styles.label}>To</Text>
                <TextInput value={form.letter_recipient_label} onChangeText={(v) => update({ letter_recipient_label: v })} maxLength={80}
                  placeholder="Who is this for?" accessibilityLabel="Letter is for" placeholderTextColor="rgba(121,81,94,0.6)" style={styles.input} />
              </View>
            )}
            <Text style={formStyles.muted}>
              {form.entry_type === "unsent_letter" ? "Unsent letters stay in your journal. LLUVIA never sends them to anyone."
                : form.entry_type === "private_letter" ? "A letter just for you to keep."
                : "Write to your future self, then seal it. Until the date you choose, LLUVIA won't show it — not even to you."}
            </Text>
            {form.entry_type === "future_letter" && (
              <View style={{ gap: 10 }}>
                <Text style={styles.label}>Seal until</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {SEAL_PRESETS.map((p) => <Chip key={p.label} label={p.label} onPress={() => seal(p.at())} />)}
                </View>
                <DateFields label="Or on a date" yearOptional={false} value={sealDraft} onChange={setSealDraft} />
                <MetallicButton label="Seal on this date" disabled={sealDraft.year.length !== 4 || !sealDraft.month || !sealDraft.day}
                  onPress={() => {
                    const d = new Date(Number(sealDraft.year), Number(sealDraft.month) - 1, Number(sealDraft.day), 9, 0);
                    if (d.getDate() !== Number(sealDraft.day)) { Alert.alert("That date doesn't exist", "Check the day and month."); return; }
                    seal(d);
                  }} />
              </View>
            )}
          </Card>
        )}

        <BlockEditor blocks={form.blocks} onChange={(blocks) => update({ blocks })}
          placeholder={`${ENTRY_TYPES.find((t) => t.value === form.entry_type)?.hint ?? "Write"}…`}
          attachments={views} onRemoveAttachment={(id) => removeAttachment.mutate(id)}
          onAddPhoto={() => void addPhotos(false)} onTakePhoto={() => void addPhotos(true)} onRecord={() => setRecording(true)} />
        {adding && <Text style={formStyles.muted} accessibilityLiveRegion="polite">Adding…</Text>}
        <Banner tone="error" text={mediaError} />
        {loose.map((v) => <AttachmentCard key={v.id} view={v} onRemove={() => removeAttachment.mutate(v.id)} />)}
        <Text style={[formStyles.muted, { fontSize: 13 }]}>{words} {words === 1 ? "word" : "words"}</Text>

        <Card style={{ gap: 12 }}>
          {moods.length > 0 && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }} accessibilityLabel="Moods recorded with this entry">
              {moods.map((m) => (
                <Chip key={m.id} label={`${moodInfo(m.mood).emoji} ${m.custom_label ?? moodInfo(m.mood).label}${m.intensity ? ` · ${m.intensity}/5` : ""}`} />
              ))}
            </View>
          )}
          <MoodPicker compact onSave={addMood} />
        </Card>

        {entry && !LETTER_TYPES.includes(form.entry_type) && (
          <Card style={{ gap: 8 }}>
            <Text style={styles.label}>Memories</Text>
            <Text style={formStyles.muted}>Keep a line from this entry as a memory about someone. Only the part you choose is kept.</Text>
            <SecondaryButton label="Keep a line as a memory" onPress={() => {
              void persist().then(() => router.push({ pathname: "/memories/edit",
                params: { entry: entryId, ...(form.is_vault ? { vault: "1" } : {}) } }));
            }} />
          </Card>
        )}

        <Card style={{ gap: 14 }}>
          <Text style={styles.label}>Tags</Text>
          <TextInput value={tagsText ?? form.tags.join(", ")} onChangeText={setTagsText} placeholder="family, travel"
            onBlur={() => { if (tagsText !== null) { update({ tags: parseTags(tagsText).slice(0, 30) }); setTagsText(null); } }}
            accessibilityLabel="Tags, separated by commas" placeholderTextColor="rgba(121,81,94,0.6)" style={styles.input} autoCapitalize="none" />
          <View style={formStyles.rowBetween}>
            <Text style={[formStyles.body, { flex: 1 }]}>Never show in &ldquo;On This Day&rdquo;</Text>
            <Switch value={form.exclude_from_resurfacing} onValueChange={(v) => update({ exclude_from_resurfacing: v })}
              accessibilityLabel="Never show this entry in On This Day" trackColor={{ true: theme.colors.metallicCrimson }} />
          </View>
          {!form.is_vault && (
            <View style={{ gap: 4 }}>
              <View style={formStyles.rowBetween}>
                <Text style={[formStyles.body, { flex: 1 }]}>AI may read this entry</Text>
                <Switch value={form.ai_allowed} disabled={!prefs.data?.journal_ai_enabled && !form.ai_allowed}
                  onValueChange={(v) => update({ ai_allowed: v })} accessibilityLabel="AI may read this entry"
                  trackColor={{ true: theme.colors.metallicCrimson }} />
              </View>
              <Text style={[formStyles.muted, { fontSize: 13 }]}>
                Off by default. When on, Journal AI and Muse may read it. Turning it off removes it from AI search.
                {!prefs.data?.journal_ai_enabled ? " Turn on Journal AI in the web app's Settings first." : ""}
              </Text>
            </View>
          )}
          <Text style={[formStyles.muted, { fontSize: 13 }]}>
            {form.is_vault
              ? "Encrypted on this phone before upload. LLUVIA's servers see only the date, type, favourite/pin flags, a letter's opening date and file sizes — never the words, title, tags, photos or voice notes."
              : "Protected by your account, encryption in transit and at rest. Standard entries aren't end-to-end encrypted — use the Private Vault for that."}
          </Text>
        </Card>
      </ScrollView>

      <VoiceRecorder visible={recording} onClose={() => setRecording(false)} onDone={(uri, ms) => {
        setRecording(false);
        setAdding(true);
        void addFile("audio", uri, "audio/mp4", { durationMs: ms })
          .catch((e) => setMediaError(journalError(e, "That voice note couldn't be added.")))
          .finally(() => setAdding(false));
      }} />
    </KeyboardAvoidingView>
  );
}

function SealedLetter({ entry, onDeleted }: { entry: Entry; onDeleted: () => void }) {
  const qc = useQueryClient();
  const opens = entry.unlock_at ? new Date(entry.unlock_at) : null;
  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Sealed letter" />
      <View style={{ padding: 20 }}>
        <Card style={{ alignItems: "center", gap: 10, paddingVertical: 32 }}>
          <Text style={{ fontSize: 44 }} importantForAccessibility="no">✉️</Text>
          <Text style={styles.sealTitle} accessibilityRole="header">A sealed letter</Text>
          <Text style={[formStyles.body, { textAlign: "center" }]}>
            Written {new Date(entry.created_at).toLocaleDateString()} · opens {opens?.toLocaleString() ?? "later"}.
          </Text>
          <Text style={[formStyles.muted, { textAlign: "center" }]}>
            LLUVIA keeps it closed until then. It contains {entry.attachment_count} {entry.attachment_count === 1 ? "file" : "files"}.
          </Text>
          <Pressable accessibilityRole="button" style={{ padding: 12 }} onPress={() => Alert.alert("Delete this letter unread?",
            "It will be removed without being opened. This can't be undone.", [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: async () => {
                await journalSync().deleteEntry(entry.id, true);
                void invalidateJournal(qc);
                onDeleted();
              } },
            ])}>
            <Text style={formStyles.danger}>Delete letter</Text>
          </Pressable>
        </Card>
      </View>
    </View>
  );
}

export default function EntryRoute() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.metallicPearlWhite }} edges={["top", "bottom"]}>
      <JournalGate><EntryScreen /></JournalGate>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: theme.fonts.display, fontSize: 30, lineHeight: 38, color: theme.colors.deepBurgundy, paddingVertical: 4 },
  label: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  input: {
    minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff",
    paddingHorizontal: 14, fontFamily: theme.fonts.body, fontSize: 16, color: theme.colors.charcoal,
  },
  vaultChip: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: theme.colors.deepBurgundy, borderRadius: 999,
    paddingHorizontal: 10, paddingVertical: 3 },
  vaultText: { fontFamily: theme.fonts.medium, fontSize: 12, color: "#fff" },
  sealTitle: { fontFamily: theme.fonts.display, fontSize: 26, color: theme.colors.deepBurgundy },
});
