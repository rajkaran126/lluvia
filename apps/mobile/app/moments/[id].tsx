import { Ionicons } from "@expo/vector-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Linking from "expo-linking";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { isVersionConflict } from "@lluvia/api-client";
import type { Moment, MomentComponent, MomentComponentType, MomentUpdate } from "@lluvia/contracts";
import { MOMENT_COMPONENT_LABELS, MOMENT_THEMES } from "@lluvia/contracts";
import { Pill, pickAndUploadPhoto, shareLink } from "@/components/celebrations";
import { Banner, Chip, Field, ScreenHeader, formStyles } from "@/components/form";
import { Card, MetallicButton, SecondaryButton } from "@/components/ui";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, keys, useContributions, useMoment, useVoiceClips } from "@/lib/queries";
import { theme } from "@/lib/theme";

type Tab = "sections" | "settings" | "share" | "responses";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const newId = () => `c${Math.random().toString(36).slice(2, 10)}`;
const BLANK: Record<MomentComponentType, Record<string, unknown>> = {
  welcome: { title: "A surprise for you", subtitle: "", button_label: "Open" },
  greeting: { text: "", signature: "" },
  cake: { message: "Make a wish", candles: 5, flavour: "strawberry", allow_microphone: true },
  gift: { style: "box", wrap: "crimson", reveal_title: "", reveal_text: "", photo: null },
  timeline: { title: "Our story", items: [{ date_label: "", title: "A moment", text: "" }] },
  gallery: { title: "", layout: "grid", photos: [] },
  countdown: { title: "Counting down", target: null, done_text: "It's time!" },
  letter: { title: "", text: "", signature: "" },
  audio: { title: "Listen", clip_id: null },
  celebration: { effect: "confetti", text: "" },
  quiz: { title: "Quiz", questions: [{ question: "Question", options: ["Option 1", "Option 2"], answer: 0, explanation: "" }] },
  treasure_hunt: { title: "Treasure hunt", steps: [{ clue: "Your first clue", answer: "", hint: "" }], final_text: "You found it!" },
  hidden_messages: { title: "Tap to open", items: [{ label: "A secret", message: "Write something here." }] },
  message_wall: { title: "Leave a message", prompt: "" },
  together: { title: "From all of us", prompt: "Add a wish and a photo" },
  invitation: { title: "You're invited", starts_at: null, timezone: "Asia/Kolkata", venue: "", details: "", dress_code: "", map_url: null },
  rsvp: { title: "Will you join us?", question: "", deadline: null, ask_guests: true, max_guests: 4 },
  finale: { title: "Surprise!", text: "", effect: "confetti" },
};

type Spec = { key: string; label: string; max: number; multiline?: boolean; kind?: "text" | "number" | "bool" | "choice"; options?: string[]; hint?: string };
const SPECS: Partial<Record<MomentComponentType, Spec[]>> = {
  welcome: [{ key: "title", label: "Title", max: 80 }, { key: "subtitle", label: "Subtitle", max: 200 }, { key: "button_label", label: "Button text", max: 30 }],
  greeting: [{ key: "text", label: "Greeting", max: 2000, multiline: true }, { key: "signature", label: "Signed", max: 60 }],
  cake: [{ key: "message", label: "Message", max: 120 }, { key: "candles", label: "Candles (1–10)", max: 2, kind: "number" },
    { key: "flavour", label: "Flavour", max: 20, kind: "choice", options: ["strawberry", "chocolate", "vanilla", "red_velvet"] },
    { key: "allow_microphone", label: "Offer “blow into the microphone” (a button always works)", max: 0, kind: "bool" }],
  gift: [{ key: "style", label: "Wrapping", max: 10, kind: "choice", options: ["box", "bag", "envelope"] },
    { key: "wrap", label: "Colour", max: 10, kind: "choice", options: ["crimson", "rose", "gold", "pearl"] },
    { key: "reveal_title", label: "Revealed title", max: 80 }, { key: "reveal_text", label: "Revealed message", max: 500, multiline: true }],
  timeline: [{ key: "title", label: "Title", max: 80 }],
  gallery: [{ key: "title", label: "Title", max: 80 }, { key: "layout", label: "Layout", max: 10, kind: "choice", options: ["grid", "scrapbook", "slideshow"] }],
  countdown: [{ key: "title", label: "Title", max: 80 }, { key: "done_text", label: "Shown when the time comes", max: 200 }],
  letter: [{ key: "title", label: "Title", max: 80 }, { key: "text", label: "Letter", max: 5000, multiline: true }, { key: "signature", label: "Signed", max: 60 }],
  audio: [{ key: "title", label: "Title", max: 80 }],
  celebration: [{ key: "effect", label: "Effect", max: 10, kind: "choice", options: ["confetti", "hearts", "petals", "sparkles"] }, { key: "text", label: "Text", max: 200 }],
  quiz: [{ key: "title", label: "Title", max: 80 }],
  treasure_hunt: [{ key: "title", label: "Title", max: 80 }, { key: "final_text", label: "When they finish", max: 500, multiline: true }],
  hidden_messages: [{ key: "title", label: "Title", max: 80 }],
  message_wall: [{ key: "title", label: "Title", max: 80 }, { key: "prompt", label: "Prompt", max: 200 }],
  together: [{ key: "title", label: "Title", max: 80 }, { key: "prompt", label: "What to ask people for", max: 200,
    hint: "People add with an invite link made on the web (LLUVIA Plus); you approve each one." }],
  invitation: [{ key: "title", label: "Title", max: 80 },
    { key: "starts_at", label: "Date and time (YYYY-MM-DDTHH:MM)", max: 16, hint: "Local time where it happens, e.g. 2027-01-31T19:30" },
    { key: "timezone", label: "Timezone", max: 64, hint: "e.g. Asia/Kolkata" }, { key: "venue", label: "Where", max: 200, multiline: true },
    { key: "details", label: "Details", max: 1000, multiline: true }, { key: "dress_code", label: "Dress code (optional)", max: 80 },
    { key: "map_url", label: "Map link (optional, https)", max: 500 }],
  rsvp: [{ key: "title", label: "Title", max: 80 }, { key: "question", label: "Question", max: 200 },
    { key: "deadline", label: "Reply by (YYYY-MM-DD, optional)", max: 10 }, { key: "ask_guests", label: "Ask about guests", max: 0, kind: "bool" },
    { key: "max_guests", label: "Most guests per reply", max: 2, kind: "number" }],
  finale: [{ key: "title", label: "Title", max: 80 }, { key: "text", label: "Message", max: 1000, multiline: true },
    { key: "effect", label: "Effect", max: 10, kind: "choice", options: ["confetti", "hearts", "petals", "sparkles"] }],
};
const LISTS: Partial<Record<MomentComponentType, { key: string; label: string; fields: { key: string; label: string; max: number; multiline?: boolean }[]; blank: Record<string, unknown>; max: number }>> = {
  timeline: { key: "items", label: "Moment", max: 20, blank: { date_label: "", title: "A moment", text: "" },
    fields: [{ key: "date_label", label: "When", max: 40 }, { key: "title", label: "Moment", max: 80 }, { key: "text", label: "Story", max: 500, multiline: true }] },
  hidden_messages: { key: "items", label: "Hidden message", max: 12, blank: { label: "Another", message: "Write something here." },
    fields: [{ key: "label", label: "Label", max: 40 }, { key: "message", label: "Message", max: 500, multiline: true }] },
  treasure_hunt: { key: "steps", label: "Clue", max: 8, blank: { clue: "Next clue", answer: "", hint: "" },
    fields: [{ key: "clue", label: "Clue", max: 300, multiline: true }, { key: "answer", label: "Answer", max: 60 }, { key: "hint", label: "Hint (optional)", max: 200 }] },
};

const toLocalText = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocalText = (t: string): string | null | "invalid" => {
  if (!t.trim()) return null;
  const m = t.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/);
  if (!m) return "invalid";
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return Number.isNaN(d.getTime()) ? "invalid" : d.toISOString();
};

function SectionEditor({ c, onChange, media, onMedia }: { c: MomentComponent; onChange: (c: MomentComponent) => void;
  media: Record<string, { url: string }>; onMedia: (id: string, url: string) => void }) {
  const set = (patch: Record<string, unknown>) => onChange({ ...(c as Any), ...patch });
  const v = c as Any;
  const clips = useVoiceClips(c.type === "audio");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const addPhoto = async (apply: (asset: { asset_id: string; caption: string; alt: string }) => void) => {
    setErr(null); setBusy(true);
    try {
      const a = await pickAndUploadPhoto();
      if (a) { onMedia(a.id, a.url); apply({ asset_id: a.id, caption: "", alt: "" }); }
    } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const list = LISTS[c.type];
  return (
    <View style={{ gap: 12 }}>
      {(SPECS[c.type] ?? []).map((s) => {
        if (s.kind === "bool") {
          return (
            <View key={s.key} style={formStyles.rowBetween}>
              <Text style={[formStyles.body, { flex: 1 }]}>{s.label}</Text>
              <Switch value={Boolean(v[s.key])} onValueChange={(x) => set({ [s.key]: x })} accessibilityLabel={s.label}
                trackColor={{ true: theme.colors.metallicCrimson, false: "#E8D6DC" }} />
            </View>
          );
        }
        if (s.kind === "choice") {
          return (
            <View key={s.key} style={{ gap: 6 }}>
              <Text style={formStyles.muted}>{s.label}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {s.options!.map((o) => <Chip key={o} label={o.replace("_", " ")} selected={v[s.key] === o} onPress={() => set({ [s.key]: o })} />)}
              </View>
            </View>
          );
        }
        if (s.kind === "number") {
          const lim = s.key === "candles" ? 10 : 20;
          return <Field key={s.key} label={s.label} keyboardType="number-pad" value={String(v[s.key] ?? "")} maxLength={2}
            onChangeText={(t) => set({ [s.key]: Math.max(1, Math.min(lim, Number(t) || 1)) })} />;
        }
        return <Field key={s.key} label={s.label} value={v[s.key] ?? ""} maxLength={s.max} multiline={s.multiline} hint={s.hint}
          style={s.multiline ? { minHeight: 90 } : undefined}
          onChangeText={(t) => set({ [s.key]: (["starts_at", "deadline", "map_url"].includes(s.key) && !t.trim()) ? null : t })} />;
      })}
      {c.type === "countdown" && (
        <CountdownTarget value={c.target} onChange={(t) => set({ target: t })} />
      )}
      {list && (
        <View style={{ gap: 10 }}>
          {(v[list.key] as Any[]).map((item: Any, i: number) => (
            <Card key={i} style={{ gap: 8, padding: 12 }}>
              <View style={formStyles.rowBetween}>
                <Text style={styles.itemLabel}>{list.label} {i + 1}</Text>
                <Pressable onPress={() => set({ [list.key]: (v[list.key] as Any[]).filter((_: Any, k: number) => k !== i) })} accessibilityRole="button"
                  accessibilityLabel={`Remove ${list.label.toLowerCase()} ${i + 1}`} hitSlop={8}><Text style={formStyles.danger}>Remove</Text></Pressable>
              </View>
              {list.fields.map((f) => (
                <Field key={f.key} label={f.label} value={item[f.key] ?? ""} maxLength={f.max} multiline={f.multiline}
                  onChangeText={(t) => set({ [list.key]: (v[list.key] as Any[]).map((x: Any, k: number) => (k === i ? { ...x, [f.key]: t } : x)) })} />
              ))}
            </Card>
          ))}
          {(v[list.key] as Any[]).length < list.max && <SecondaryButton label={`Add ${list.label.toLowerCase()}`}
            onPress={() => set({ [list.key]: [...v[list.key], { ...list.blank }] })} />}
        </View>
      )}
      {c.type === "quiz" && (
        <View style={{ gap: 10 }}>
          <Text style={formStyles.muted}>Answers are part of the page, so keep it fun, not secret.</Text>
          {c.questions.map((q, i) => {
            const upd = (patch: Record<string, unknown>) => set({ questions: c.questions.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
            return (
              <Card key={i} style={{ gap: 8, padding: 12 }}>
                <View style={formStyles.rowBetween}>
                  <Text style={styles.itemLabel}>Question {i + 1}</Text>
                  <Pressable onPress={() => set({ questions: c.questions.filter((_, k) => k !== i) })} accessibilityRole="button"
                    accessibilityLabel={`Remove question ${i + 1}`} hitSlop={8}><Text style={formStyles.danger}>Remove</Text></Pressable>
                </View>
                <Field label="Question" value={q.question} maxLength={200} onChangeText={(t) => upd({ question: t })} />
                {q.options.map((o, k) => (
                  <View key={k} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Pressable onPress={() => upd({ answer: k })} accessibilityRole="radio" accessibilityState={{ selected: q.answer === k }}
                      accessibilityLabel={`Option ${k + 1} is the right answer`} hitSlop={8}>
                      <Ionicons name={q.answer === k ? "radio-button-on" : "radio-button-off"} size={22} color={theme.colors.metallicCrimson} />
                    </Pressable>
                    <TextInput value={o} maxLength={100} accessibilityLabel={`Option ${k + 1}`} style={[styles.input, { flex: 1 }]}
                      onChangeText={(t) => upd({ options: q.options.map((x, j) => (j === k ? t : x)) })} />
                  </View>
                ))}
                {q.options.length < 4 && <Pressable onPress={() => upd({ options: [...q.options, `Option ${q.options.length + 1}`] })} accessibilityRole="button"><Text style={formStyles.link}>+ Option</Text></Pressable>}
              </Card>
            );
          })}
          {c.questions.length < 10 && <SecondaryButton label="Add question" onPress={() => set({ questions: [...c.questions, { question: "Question", options: ["Option 1", "Option 2"], answer: 0, explanation: "" }] })} />}
        </View>
      )}
      {c.type === "gallery" && (
        <View style={{ gap: 8 }}>
          {c.photos.map((p, i) => (
            <View key={`${p.asset_id}-${i}`} style={formStyles.rowBetween}>
              <Text style={[formStyles.body, { flex: 1 }]}>Photo {i + 1}{media[p.asset_id] ? "" : " (uploaded)"}</Text>
              <Pressable onPress={() => set({ photos: c.photos.filter((_, k) => k !== i) })} accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`}><Text style={formStyles.danger}>Remove</Text></Pressable>
            </View>
          ))}
          {c.photos.length < 30 && <SecondaryButton label={busy ? "Uploading…" : "Add a photo"} onPress={() => void addPhoto((p) => set({ photos: [...c.photos, p] }))} />}
        </View>
      )}
      {c.type === "gift" && (
        <View style={{ gap: 8 }}>
          <Text style={formStyles.muted}>{c.photo ? "A photo is inside." : "No photo inside."}</Text>
          <View style={{ flexDirection: "row", gap: 16 }}>
            <Pressable onPress={() => void addPhoto((p) => set({ photo: p }))} accessibilityRole="button"><Text style={formStyles.link}>{busy ? "Uploading…" : c.photo ? "Replace photo" : "Add a photo"}</Text></Pressable>
            {c.photo && <Pressable onPress={() => set({ photo: null })} accessibilityRole="button"><Text style={formStyles.danger}>Remove photo</Text></Pressable>}
          </View>
        </View>
      )}
      {c.type === "audio" && (
        <View style={{ gap: 6 }}>
          <Text style={formStyles.muted}>Recording</Text>
          {clips.isError ? <Text style={formStyles.muted}>{errorMessage(clips.error)}</Text> : (clips.data?.length ?? 0) === 0 ? (
            <Text style={formStyles.muted}>No recordings yet. Make one in Voice greetings (LLUVIA Plus).</Text>
          ) : (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {clips.data!.map((x) => <Chip key={x.id} label={x.title} selected={c.clip_id === x.id} onPress={() => set({ clip_id: x.id })} />)}
            </View>
          )}
        </View>
      )}
      {err && <Banner tone="error" text={err} />}
    </View>
  );
}

function CountdownTarget({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const [text, setText] = useState(toLocalText(value));
  const parsed = fromLocalText(text);
  return (
    <Field label="Counting down to (YYYY-MM-DD HH:MM, your time)" value={text} maxLength={16}
      error={parsed === "invalid" ? "Use the format 2027-01-31 19:30." : null}
      onChangeText={setText} onBlur={() => { if (parsed !== "invalid") onChange(parsed); }} />
  );
}

export default function MomentEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const qc = useQueryClient();
  const query = useMoment(id);
  const contributions = useContributions(id);
  const [page, setPage] = useState<Moment | null>(null);
  const [media, setMedia] = useState<Record<string, { url: string }>>({});
  const [tab, setTab] = useState<Tab>("sections");
  const [open, setOpen] = useState<string | null>(null);
  const [state, setState] = useState<"saved" | "pending" | "saving" | "error">("saved");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [unlockText, setUnlockText] = useState("");
  const [expiryText, setExpiryText] = useState("");
  const latest = useRef<Moment | null>(null);
  const pending = useRef<Omit<MomentUpdate, "version">>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (query.data && !latest.current) {
      latest.current = query.data; setPage(query.data); setMedia(query.data.media);
      setUnlockText(toLocalText(query.data.unlock_at)); setExpiryText(toLocalText(query.data.expires_at));
    }
  }, [query.data]);

  const accept = useCallback((m: Moment) => {
    latest.current = m; setPage(m); setMedia((x) => ({ ...x, ...m.media }));
    void qc.invalidateQueries({ queryKey: keys.moments() });
  }, [qc]);

  const flush = useCallback(async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const cur = latest.current;
    const patch = pending.current;
    if (!cur || Object.keys(patch).length === 0) return;
    pending.current = {};
    setState("saving");
    try {
      const m = await api.moments.update(cur.id, { version: cur.version, ...patch });
      const merged = pending.current.doc ? ({ ...m, doc: pending.current.doc } as Moment) : m;
      latest.current = merged; setPage(merged); setMedia((x) => ({ ...x, ...m.media }));
      setError(null); setState(Object.keys(pending.current).length ? "pending" : "saved");
      void qc.invalidateQueries({ queryKey: keys.moments() });
    } catch (e) {
      if (isVersionConflict(e)) {
        accept((e.details as { current: Moment }).current);
        setNotice("This page was changed on another device, so we loaded the latest version. Your last change wasn't saved.");
        setState("saved");
      } else { pending.current = { ...patch, ...pending.current }; setError(errorMessage(e)); setState("error"); }
    }
  }, [qc, accept]);

  const save = useCallback((patch: Omit<MomentUpdate, "version">, immediate = false) => {
    const cur = latest.current;
    if (!cur) return;
    pending.current = { ...pending.current, ...patch };
    const next = { ...cur, ...patch } as Moment;
    latest.current = next; setPage(next); setState("pending");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), immediate ? 0 : 900);
  }, [flush]);
  useEffect(() => () => { void flush(); }, [flush]);

  const run = useMutation({
    mutationFn: async (op: () => Promise<Moment>) => { await flush(); return op(); },
    onSuccess: (m) => { accept(m); void invalidateCelebrations(qc); },
    onError: (e) => setError(errorMessage(e)),
  });
  const moderate = useMutation({
    mutationFn: async ({ cid, status }: { cid: string; status: "approved" | "hidden" | "delete" }) => {
      if (status === "delete") await api.moments.removeContribution(cid);
      else await api.moments.moderate(cid, status);
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: keys.contributions(id) }); void qc.invalidateQueries({ queryKey: keys.moments() }); },
  });

  if (query.isError) return <SafeAreaView style={styles.screen}><ScreenHeader title="Surprise page" /><View style={{ padding: 20 }}><Banner tone="error" text={errorMessage(query.error)} /></View></SafeAreaView>;
  if (!page) return <SafeAreaView style={styles.screen}><ScreenHeader title="Surprise page" /></SafeAreaView>;

  const comps = page.doc.components;
  const setComps = (components: MomentComponent[]) => save({ doc: { version: 1, components } });
  const update = (c: MomentComponent) => setComps(comps.map((x) => (x.id === c.id ? c : x)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= comps.length) return;
    const n = [...comps]; [n[i], n[j]] = [n[j], n[i]]; setComps(n);
  };
  const live = page.status === "published";
  const items = contributions.data ?? [];

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScreenHeader title={page.title} right={<Text style={formStyles.muted} accessibilityLiveRegion="polite">
        {state === "saving" ? "Saving…" : state === "pending" ? "Editing…" : state === "error" ? "Not saved" : "Saved"}</Text>} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
        {(["sections", "settings", "share", "responses"] as Tab[]).map((t) => (
          <Chip key={t} selected={tab === t} onPress={() => setTab(t)}
            label={t === "sections" ? "Sections" : t === "settings" ? "Settings" : t === "share" ? (live ? "Share" : "Publish") : `Responses${page.pending_messages ? ` (${page.pending_messages})` : ""}`} />
        ))}
      </ScrollView>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <Pill text={live ? (page.has_unpublished_changes ? "Live · unpublished changes" : "Live") : page.status === "unpublished" ? "Unpublished" : "Draft"} strong={live} />
        </View>
        {notice && <Banner text={notice} />}
        {error && <Banner tone="error" text={error} />}

        {tab === "sections" && (
          <View style={{ gap: 10 }}>
            <Field label="Page title (only you see this)" value={page.title} maxLength={80} onChangeText={(t) => save({ title: t || "Untitled" })} />
            {comps.map((c, i) => (
              <Card key={c.id} style={{ gap: 8, padding: 12 }}>
                <Pressable onPress={() => setOpen(open === c.id ? null : c.id)} accessibilityRole="button" accessibilityState={{ expanded: open === c.id }}
                  accessibilityLabel={`${i + 1}. ${MOMENT_COMPONENT_LABELS[c.type]}${c.hidden ? ", hidden" : ""}. ${open === c.id ? "Collapse" : "Edit"}`}>
                  <Text style={styles.sectionTitle}>{i + 1}. {MOMENT_COMPONENT_LABELS[c.type]}{c.hidden ? " (hidden)" : ""}</Text>
                </Pressable>
                <View style={{ flexDirection: "row", gap: 18, flexWrap: "wrap" }}>
                  <Pressable disabled={i === 0} onPress={() => move(i, -1)} accessibilityRole="button" accessibilityLabel={`Move ${MOMENT_COMPONENT_LABELS[c.type]} up`} hitSlop={8}><Text style={[formStyles.link, i === 0 && { opacity: 0.4 }]}>Up</Text></Pressable>
                  <Pressable disabled={i === comps.length - 1} onPress={() => move(i, 1)} accessibilityRole="button" accessibilityLabel={`Move ${MOMENT_COMPONENT_LABELS[c.type]} down`} hitSlop={8}><Text style={[formStyles.link, i === comps.length - 1 && { opacity: 0.4 }]}>Down</Text></Pressable>
                  <Pressable onPress={() => update({ ...c, hidden: !c.hidden })} accessibilityRole="button" accessibilityLabel={`${c.hidden ? "Show" : "Hide"} ${MOMENT_COMPONENT_LABELS[c.type]}`} hitSlop={8}><Text style={formStyles.link}>{c.hidden ? "Show" : "Hide"}</Text></Pressable>
                  <Pressable onPress={() => setComps(comps.filter((x) => x.id !== c.id))} accessibilityRole="button" accessibilityLabel={`Remove ${MOMENT_COMPONENT_LABELS[c.type]}`} hitSlop={8}><Text style={formStyles.danger}>Remove</Text></Pressable>
                </View>
                {open === c.id && <SectionEditor c={c} onChange={update} media={media} onMedia={(k, url) => setMedia((m) => ({ ...m, [k]: { url } }))} />}
              </Card>
            ))}
            {comps.length < 30 && (
              <Card style={{ gap: 8 }}>
                <Text style={formStyles.section}>Add a section</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {(Object.keys(MOMENT_COMPONENT_LABELS) as MomentComponentType[]).map((t) => (
                    <Chip key={t} label={MOMENT_COMPONENT_LABELS[t]} onPress={() => {
                      const c = { id: newId(), type: t, ...BLANK[t] } as MomentComponent;
                      setComps([...comps, c]); setOpen(c.id);
                    }} />
                  ))}
                </View>
              </Card>
            )}
            <Text style={formStyles.muted}>Hidden sections stay in your draft and are never published.</Text>
          </View>
        )}

        {tab === "settings" && (
          <View style={{ gap: 14 }}>
            <Text style={formStyles.muted}>Look</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {MOMENT_THEMES.map((t) => <Chip key={t.value} label={t.label} selected={page.theme === t.value} onPress={() => save({ theme: t.value }, true)} />)}
            </View>
            <Field label={page.has_password ? "Change password" : "Password (optional)"} value={password} onChangeText={setPassword}
              secureTextEntry maxLength={64} hint="At least 4 characters. Tell the person yourself; LLUVIA doesn't send it." />
            <View style={{ flexDirection: "row", gap: 18 }}>
              <Pressable disabled={password.length < 4} onPress={() => { run.mutate(() => api.moments.setPassword(page.id, password)); setPassword(""); }} accessibilityRole="button">
                <Text style={[formStyles.link, password.length < 4 && { opacity: 0.4 }]}>{page.has_password ? "Change password" : "Set password"}</Text></Pressable>
              {page.has_password && <Pressable onPress={() => run.mutate(() => api.moments.setPassword(page.id, null))} accessibilityRole="button"><Text style={formStyles.danger}>Remove password</Text></Pressable>}
            </View>
            <Field label="Opens at (YYYY-MM-DD HH:MM, optional)" value={unlockText} onChangeText={setUnlockText} maxLength={16}
              error={fromLocalText(unlockText) === "invalid" ? "Use the format 2027-01-31 19:30." : null}
              onBlur={() => { const p = fromLocalText(unlockText); if (p !== "invalid") save({ unlock_at: p }, true); }}
              hint="Before then, visitors see only a countdown." />
            <Field label="Closes at (YYYY-MM-DD HH:MM, optional)" value={expiryText} onChangeText={setExpiryText} maxLength={16}
              error={fromLocalText(expiryText) === "invalid" ? "Use the format 2027-01-31 19:30." : null}
              onBlur={() => { const p = fromLocalText(expiryText); if (p !== "invalid") save({ expires_at: p }, true); }} />
            <View style={formStyles.rowBetween}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={formStyles.body}>Count visits (anonymous)</Text>
                <Text style={formStyles.muted}>Daily totals only. No names, addresses or cookies, and the page says so.</Text>
              </View>
              <Switch value={page.analytics_enabled} onValueChange={(x) => save({ analytics_enabled: x }, true)} accessibilityLabel="Count visits anonymously"
                trackColor={{ true: theme.colors.metallicCrimson, false: "#E8D6DC" }} />
            </View>
          </View>
        )}

        {tab === "share" && (
          <View style={{ gap: 12 }}>
            {page.publish_problems.length > 0 && <Banner text={`Before publishing: ${page.publish_problems.join(" ")}`} />}
            {(!live || page.has_unpublished_changes) && (
              <MetallicButton label={live ? "Publish changes" : "Publish"} busy={run.isPending} disabled={page.publish_problems.length > 0}
                onPress={() => run.mutate(async () => (await api.moments.publish(page.id)).moment)}
                accessibilityHint={page.published_at ? undefined : "Uses one of your surprise pages this month"} />
            )}
            {page.public_url ? (
              <Card style={{ gap: 10 }}>
                <Text style={formStyles.muted}>Private link</Text>
                <Text style={formStyles.body} selectable>{page.public_url}</Text>
                <View style={{ flexDirection: "row", gap: 18, flexWrap: "wrap" }}>
                  <Pressable onPress={() => void shareLink(page.public_url!, page.share_title || "A surprise for you")} accessibilityRole="button"><Text style={formStyles.link}>Share…</Text></Pressable>
                  <Pressable onPress={() => void Linking.openURL(page.public_url!)} accessibilityRole="link"><Text style={formStyles.link}>Open</Text></Pressable>
                  <Pressable onPress={() => Alert.alert("Replace the link?", "The current link stops working straight away. You'll get a new one to share.", [
                    { text: "Cancel", style: "cancel" }, { text: "Replace", onPress: () => run.mutate(() => api.moments.revokeLink(page.id)) }])} accessibilityRole="button">
                    <Text style={formStyles.link}>Replace link</Text></Pressable>
                  <Pressable onPress={() => run.mutate(() => api.moments.unpublish(page.id))} accessibilityRole="button"><Text style={formStyles.danger}>Unpublish</Text></Pressable>
                </View>
                <Text style={formStyles.muted}>Sharing opens your own apps; LLUVIA doesn&apos;t send anything.</Text>
              </Card>
            ) : <Text style={formStyles.body}>{page.status === "unpublished" ? "Unpublished: the link doesn't work. Publish again to bring it back." : "Publish the page to get a link you can share."}</Text>}
            <SecondaryButton label="Preview the draft in your browser" onPress={() => run.mutate(async () => {
              const l = await api.moments.previewLink(page.id);
              await Linking.openURL(l.url);
              return latest.current!;
            })} />
            <Text style={formStyles.muted}>The preview link is private and lasts 30 minutes.</Text>
          </View>
        )}

        {tab === "responses" && (
          <View style={{ gap: 10 }}>
            {contributions.isError && <Banner tone="error" text={errorMessage(contributions.error)} />}
            {items.length === 0 && <Text style={formStyles.body}>No messages or RSVPs yet.</Text>}
            {items.map((r) => (
              <Card key={r.id} style={{ gap: 6 }}>
                <Text style={styles.sectionTitle}>{r.name}{r.kind === "rsvp" ? ` — ${r.rsvp_response === "yes" ? "Coming" : r.rsvp_response === "no" ? "Can't come" : "Maybe"}${r.guests ? ` +${r.guests}` : ""}` : ""}</Text>
                {r.message ? <Text style={formStyles.body}>{r.message}</Text> : null}
                <Text style={formStyles.muted}>{r.kind === "rsvp" ? "RSVP (only you see it)" : r.status === "pending" ? "Waiting for approval" : r.status === "approved" ? "Shown on the page" : "Hidden"}</Text>
                <View style={{ flexDirection: "row", gap: 18 }}>
                  {r.kind !== "rsvp" && r.status !== "approved" && <Pressable onPress={() => moderate.mutate({ cid: r.id, status: "approved" })} accessibilityRole="button"><Text style={formStyles.link}>Approve</Text></Pressable>}
                  {r.kind !== "rsvp" && r.status === "approved" && <Pressable onPress={() => moderate.mutate({ cid: r.id, status: "hidden" })} accessibilityRole="button"><Text style={formStyles.link}>Hide</Text></Pressable>}
                  <Pressable onPress={() => moderate.mutate({ cid: r.id, status: "delete" })} accessibilityRole="button" accessibilityLabel={`Delete from ${r.name}`}><Text style={formStyles.danger}>Delete</Text></Pressable>
                </View>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.metallicPearlWhite },
  itemLabel: { fontFamily: theme.fonts.medium, fontSize: 14, color: theme.colors.deepBurgundy },
  sectionTitle: { fontFamily: theme.fonts.medium, fontSize: 16, color: theme.colors.deepBurgundy },
  input: { minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: "rgba(121,81,94,0.25)", backgroundColor: "#fff", paddingHorizontal: 12,
    fontFamily: theme.fonts.body, fontSize: 15, color: theme.colors.charcoal },
});
