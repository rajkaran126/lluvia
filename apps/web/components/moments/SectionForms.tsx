"use client";

/** Field editors for each surprise-page section type. Every field is plain text; nothing is interpreted. */
import Link from "next/link";
import { useRef, useState } from "react";
import type {
  MediaRef, MomentComponent, MomentComponentType, MomentEffect, PhotoRef,
} from "@lluvia/contracts";
import { MOMENT_COMPONENT_LABELS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { useGreetings, useMemories, useVoiceClips } from "@/lib/queries";

export type Patch<T> = (patch: Partial<T>) => void;
type MediaSink = (id: string, ref: MediaRef) => void;

const newId = () => `c${Math.random().toString(36).slice(2, 10)}`;

export function blankSection(type: MomentComponentType): MomentComponent {
  const id = newId();
  switch (type) {
    case "welcome": return { id, type, title: "A surprise for you", subtitle: "", button_label: "Open" };
    case "greeting": return { id, type, text: "", signature: "" };
    case "cake": return { id, type, message: "Make a wish", candles: 5, flavour: "strawberry", allow_microphone: true };
    case "gift": return { id, type, style: "box", wrap: "crimson", reveal_title: "", reveal_text: "", photo: null };
    case "timeline": return { id, type, title: "Our story", items: [{ date_label: "", title: "A moment", text: "" }] };
    case "gallery": return { id, type, title: "", layout: "grid", photos: [] };
    case "countdown": return { id, type, title: "Counting down", target: null, done_text: "It's time!" };
    case "letter": return { id, type, title: "", text: "", signature: "" };
    case "audio": return { id, type, title: "Listen", clip_id: null };
    case "celebration": return { id, type, effect: "confetti", text: "" };
    case "quiz": return { id, type, title: "Quiz", questions: [{ question: "Question", options: ["Option 1", "Option 2"], answer: 0, explanation: "" }] };
    case "treasure_hunt": return { id, type, title: "Treasure hunt", steps: [{ clue: "Your first clue", answer: "", hint: "" }], final_text: "You found it!" };
    case "hidden_messages": return { id, type, title: "Tap to open", items: [{ label: "A secret", message: "Write something here." }] };
    case "message_wall": return { id, type, title: "Leave a message", prompt: "" };
    case "together": return { id, type, title: "From all of us", prompt: "Add a wish and a photo" };
    case "invitation": return { id, type, title: "You're invited", starts_at: null, timezone: "Asia/Kolkata", venue: "", details: "", dress_code: "", map_url: null };
    case "rsvp": return { id, type, title: "Will you join us?", question: "", deadline: null, ask_guests: true, max_guests: 4 };
    case "finale": return { id, type, title: "Surprise!", text: "", effect: "confetti" };
  }
}

export function sectionSummary(c: MomentComponent): string {
  const t = (s?: string | null) => (s || "").trim();
  switch (c.type) {
    case "welcome": case "letter": case "finale": case "countdown": case "audio": case "message_wall": case "invitation":
    case "rsvp": case "quiz": case "treasure_hunt": case "hidden_messages": case "together":
      return t(c.title) || MOMENT_COMPONENT_LABELS[c.type];
    case "greeting": return t(c.text).slice(0, 60) || "Empty greeting";
    case "cake": return `${c.candles} candles · ${t(c.message)}`;
    case "gift": return t(c.reveal_title) || "A wrapped gift";
    case "timeline": return `${t(c.title) || "Timeline"} · ${c.items.length} moments`;
    case "gallery": return `${t(c.title) || "Photos"} · ${c.photos.length} photos`;
    case "celebration": return `${c.effect} · ${t(c.text)}`;
  }
}

// --- small field helpers -----------------------------------------------------------------------
function Field({ id, label, value, onChange, max, area, rows = 3, hint, placeholder }: {
  id: string; label: string; value: string; onChange: (v: string) => void; max: number; area?: boolean; rows?: number;
  hint?: string; placeholder?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      {area ? <textarea id={id} className="input" rows={rows} value={value} maxLength={max} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-h` : undefined} />
        : <input id={id} className="input" value={value} maxLength={max} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-h` : undefined} />}
      {hint && <p id={`${id}-h`} className="mt-1 text-xs text-muted-rose">{hint}</p>}
    </div>
  );
}

function Choice<T extends string>({ id, label, value, options, onChange }: {
  id: string; label: string; value: T; options: [T, string][]; onChange: (v: T) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}

const EFFECTS: [MomentEffect, string][] = [["confetti", "Confetti"], ["hearts", "Hearts"], ["petals", "Petals"], ["sparkles", "Sparkles"]];

function ListControls({ i, n, onMove, onRemove, label }: { i: number; n: number; onMove: (d: -1 | 1) => void; onRemove: () => void; label: string }) {
  return (
    <div className="flex gap-1">
      <button type="button" className="btn-ghost !px-2 !py-1" disabled={i === 0} onClick={() => onMove(-1)} aria-label={`Move ${label} up`}>↑</button>
      <button type="button" className="btn-ghost !px-2 !py-1" disabled={i === n - 1} onClick={() => onMove(1)} aria-label={`Move ${label} down`}>↓</button>
      <button type="button" className="btn-ghost !px-2 !py-1 text-[#A30E19]" onClick={onRemove} aria-label={`Remove ${label}`}><Icons.trash className="h-4 w-4" /></button>
    </div>
  );
}

function move<T>(list: T[], i: number, d: -1 | 1): T[] {
  const next = [...list];
  const j = i + d;
  if (j < 0 || j >= next.length) return list;
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

function PhotoInput({ id, photo, media, onMedia, onChange, label = "Photo" }: {
  id: string; photo: PhotoRef | null | undefined; media: Record<string, MediaRef>; onMedia: MediaSink;
  onChange: (p: PhotoRef | null) => void; label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const upload = async (file: File) => {
    setBusy(true); setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const a = await api.moments.uploadPhoto(form);
      onMedia(a.id, { url: a.url, width: a.width, height: a.height });
      onChange({ asset_id: a.id, caption: photo?.caption ?? "", alt: photo?.alt ?? "" });
    } catch (e) { setError(e); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const m = photo ? media[photo.asset_id] : undefined;
  return (
    <div>
      <p className="label" id={`${id}-l`}>{label}</p>
      <div className="flex flex-wrap items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {m && <img src={m.url} alt="" className="h-16 w-16 rounded-md object-cover" />}
        <input ref={input} id={id} type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} aria-labelledby={`${id}-l`} />
        <button type="button" className="btn-secondary !px-4 !py-2 text-sm" disabled={busy} onClick={() => input.current?.click()}>
          <Icons.upload className="h-4 w-4" />{busy ? "Uploading…" : photo ? "Replace" : "Upload"}
        </button>
        {photo && <button type="button" className="btn-ghost text-sm" onClick={() => onChange(null)}>Remove</button>}
      </div>
      {photo && (
        <input className="input mt-2" value={photo.alt ?? ""} maxLength={200} aria-label="Describe the photo for people who can't see it"
          placeholder="Describe the photo (for screen readers)" onChange={(e) => onChange({ ...photo, alt: e.target.value })} />
      )}
      <FormError message={errorMessage(error)} />
    </div>
  );
}

// --- per-type forms ----------------------------------------------------------------------------
export function SectionForm({ c, onChange, media, onMedia }: {
  c: MomentComponent; onChange: (c: MomentComponent) => void; media: Record<string, MediaRef>; onMedia: MediaSink;
}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const set = (patch: Record<string, unknown>) => onChange({ ...c, ...patch } as any);
  const f = (k: string) => `${c.id}-${k}`;
  switch (c.type) {
    case "welcome":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <Field id={f("s")} label="Subtitle" value={c.subtitle} max={200} onChange={(v) => set({ subtitle: v })} />
        <Field id={f("b")} label="Button text" value={c.button_label} max={30} onChange={(v) => set({ button_label: v })} />
        <p className="text-xs text-muted-rose">When the welcome is the first section, visitors see it first and press the button to open the rest.</p>
      </div>);
    case "greeting":
      return <GreetingForm c={c} set={set} f={f} />;
    case "cake":
      return (<div className="grid gap-3 sm:grid-cols-2">
        <Field id={f("m")} label="Message" value={c.message} max={120} onChange={(v) => set({ message: v })} />
        <div><label htmlFor={f("n")} className="label">Candles</label>
          <input id={f("n")} type="number" min={1} max={10} className="input" value={c.candles}
            onChange={(e) => set({ candles: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })} /></div>
        <Choice id={f("fl")} label="Flavour" value={c.flavour} onChange={(v) => set({ flavour: v })}
          options={[["strawberry", "Strawberry"], ["chocolate", "Chocolate"], ["vanilla", "Vanilla"], ["red_velvet", "Red velvet"]]} />
        <label className="mt-7 flex items-center gap-2 text-sm"><input type="checkbox" checked={c.allow_microphone}
          onChange={(e) => set({ allow_microphone: e.target.checked })} />Offer “blow into the microphone” (a button always works too)</label>
      </div>);
    case "gift":
      return (<div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice id={f("st")} label="Wrapping" value={c.style} onChange={(v) => set({ style: v })} options={[["box", "Box"], ["bag", "Bag"], ["envelope", "Envelope"]]} />
          <Choice id={f("w")} label="Colour" value={c.wrap} onChange={(v) => set({ wrap: v })} options={[["crimson", "Crimson"], ["rose", "Rose"], ["gold", "Gold"], ["pearl", "Pearl"]]} />
        </div>
        <Field id={f("rt")} label="Revealed title" value={c.reveal_title} max={80} onChange={(v) => set({ reveal_title: v })} />
        <Field id={f("rx")} label="Revealed message" value={c.reveal_text} max={500} area onChange={(v) => set({ reveal_text: v })} />
        <PhotoInput id={f("p")} photo={c.photo} media={media} onMedia={onMedia} onChange={(p) => set({ photo: p })} label="Photo inside (optional)" />
      </div>);
    case "timeline":
      return <TimelineForm c={c} set={set} f={f} media={media} onMedia={onMedia} />;
    case "gallery":
      return (<div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
          <Choice id={f("l")} label="Layout" value={c.layout} onChange={(v) => set({ layout: v })} options={[["grid", "Grid"], ["scrapbook", "Scrapbook"], ["slideshow", "Slideshow"]]} />
        </div>
        <ul className="space-y-3">
          {c.photos.map((p, i) => (
            <li key={`${p.asset_id}-${i}`} className="rounded-lg border border-muted-rose/20 p-3">
              <div className="flex items-start justify-between gap-2">
                <PhotoInput id={f(`p${i}`)} photo={p} media={media} onMedia={onMedia} label={`Photo ${i + 1}`}
                  onChange={(np) => set({ photos: np ? c.photos.map((x, k) => (k === i ? np : x)) : c.photos.filter((_, k) => k !== i) })} />
                <ListControls i={i} n={c.photos.length} label={`photo ${i + 1}`} onMove={(d) => set({ photos: move(c.photos, i, d) })}
                  onRemove={() => set({ photos: c.photos.filter((_, k) => k !== i) })} />
              </div>
              <input className="input mt-2" value={p.caption ?? ""} maxLength={140} aria-label={`Caption for photo ${i + 1}`} placeholder="Caption (optional)"
                onChange={(e) => set({ photos: c.photos.map((x, k) => (k === i ? { ...x, caption: e.target.value } : x)) })} />
            </li>
          ))}
        </ul>
        {c.photos.length < 30 && <AddPhoto id={f("add")} media={media} onMedia={onMedia} onAdd={(p) => set({ photos: [...c.photos, p] })} />}
      </div>);
    case "countdown":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <LocalDateTime id={f("d")} label="Counting down to" value={c.target} onChange={(v) => set({ target: v })} />
        <Field id={f("x")} label="Shown when the time comes" value={c.done_text} max={200} onChange={(v) => set({ done_text: v })} />
      </div>);
    case "letter":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <Field id={f("x")} label="Letter" value={c.text} max={5000} area rows={8} onChange={(v) => set({ text: v })} />
        <Field id={f("s")} label="Signed" value={c.signature} max={60} onChange={(v) => set({ signature: v })} />
      </div>);
    case "audio":
      return <AudioForm c={c} set={set} f={f} onMedia={onMedia} />;
    case "celebration":
      return (<div className="grid gap-3 sm:grid-cols-2">
        <Choice id={f("e")} label="Effect" value={c.effect} options={EFFECTS} onChange={(v) => set({ effect: v })} />
        <Field id={f("x")} label="Text" value={c.text} max={200} onChange={(v) => set({ text: v })} />
      </div>);
    case "quiz":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <p className="text-xs text-muted-rose">Answers are part of the page, so a curious visitor could find them. Keep it fun, not secret.</p>
        <ol className="space-y-3">
          {c.questions.map((q, i) => {
            const upd = (patch: Partial<typeof q>) => set({ questions: c.questions.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
            return (
              <li key={i} className="space-y-2 rounded-lg border border-muted-rose/20 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1"><Field id={f(`q${i}`)} label={`Question ${i + 1}`} value={q.question} max={200} onChange={(v) => upd({ question: v })} /></div>
                  <ListControls i={i} n={c.questions.length} label={`question ${i + 1}`} onMove={(d) => set({ questions: move(c.questions, i, d) })}
                    onRemove={() => set({ questions: c.questions.filter((_, k) => k !== i) })} />
                </div>
                <fieldset>
                  <legend className="label">Options (choose the right one)</legend>
                  {q.options.map((o, k) => (
                    <div key={k} className="mb-2 flex items-center gap-2">
                      <input type="radio" name={f(`a${i}`)} checked={q.answer === k} onChange={() => upd({ answer: k })} aria-label={`Option ${k + 1} is correct`} />
                      <input className="input" value={o} maxLength={100} aria-label={`Option ${k + 1}`}
                        onChange={(e) => upd({ options: q.options.map((x, j) => (j === k ? e.target.value : x)) })} />
                      {q.options.length > 2 && <button type="button" className="btn-ghost !px-2" aria-label={`Remove option ${k + 1}`}
                        onClick={() => upd({ options: q.options.filter((_, j) => j !== k), answer: q.answer >= k && q.answer > 0 ? q.answer - 1 : q.answer })}>×</button>}
                    </div>
                  ))}
                  {q.options.length < 4 && <button type="button" className="btn-ghost text-sm" onClick={() => upd({ options: [...q.options, `Option ${q.options.length + 1}`] })}>+ Option</button>}
                </fieldset>
                <Field id={f(`e${i}`)} label="Explanation (optional)" value={q.explanation} max={300} onChange={(v) => upd({ explanation: v })} />
              </li>
            );
          })}
        </ol>
        {c.questions.length < 10 && <button type="button" className="btn-secondary !px-4 !py-2 text-sm"
          onClick={() => set({ questions: [...c.questions, { question: "Question", options: ["Option 1", "Option 2"], answer: 0, explanation: "" }] })}>+ Question</button>}
      </div>);
    case "treasure_hunt":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <p className="text-xs text-muted-rose">Answers are checked in the visitor&apos;s browser (capitals and accents don&apos;t matter), so they aren&apos;t secret.</p>
        <ol className="space-y-3">
          {c.steps.map((s, i) => {
            const upd = (patch: Partial<typeof s>) => set({ steps: c.steps.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
            return (
              <li key={i} className="space-y-2 rounded-lg border border-muted-rose/20 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1"><Field id={f(`c${i}`)} label={`Clue ${i + 1}`} value={s.clue} max={300} area rows={2} onChange={(v) => upd({ clue: v })} /></div>
                  <ListControls i={i} n={c.steps.length} label={`clue ${i + 1}`} onMove={(d) => set({ steps: move(c.steps, i, d) })}
                    onRemove={() => set({ steps: c.steps.filter((_, k) => k !== i) })} />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field id={f(`a${i}`)} label="Answer" value={s.answer} max={60} onChange={(v) => upd({ answer: v })} />
                  <Field id={f(`h${i}`)} label="Hint (optional)" value={s.hint} max={200} onChange={(v) => upd({ hint: v })} />
                </div>
              </li>
            );
          })}
        </ol>
        {c.steps.length < 8 && <button type="button" className="btn-secondary !px-4 !py-2 text-sm" onClick={() => set({ steps: [...c.steps, { clue: "Next clue", answer: "", hint: "" }] })}>+ Clue</button>}
        <Field id={f("ft")} label="When they finish" value={c.final_text} max={500} area rows={2} onChange={(v) => set({ final_text: v })} />
      </div>);
    case "hidden_messages":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <ul className="space-y-3">
          {c.items.map((it, i) => {
            const upd = (patch: Partial<typeof it>) => set({ items: c.items.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
            return (
              <li key={i} className="grid gap-2 rounded-lg border border-muted-rose/20 p-3 sm:grid-cols-[1fr_2fr_auto]">
                <Field id={f(`l${i}`)} label="Label" value={it.label} max={40} onChange={(v) => upd({ label: v })} />
                <Field id={f(`m${i}`)} label="Hidden message" value={it.message} max={500} area rows={2} onChange={(v) => upd({ message: v })} />
                <ListControls i={i} n={c.items.length} label={`message ${i + 1}`} onMove={(d) => set({ items: move(c.items, i, d) })}
                  onRemove={() => set({ items: c.items.filter((_, k) => k !== i) })} />
              </li>
            );
          })}
        </ul>
        {c.items.length < 12 && <button type="button" className="btn-secondary !px-4 !py-2 text-sm" onClick={() => set({ items: [...c.items, { label: "Another", message: "Write something here." }] })}>+ Hidden message</button>}
      </div>);
    case "message_wall":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <Field id={f("p")} label="Prompt" value={c.prompt} max={200} onChange={(v) => set({ prompt: v })} />
        <p className="text-xs text-muted-rose">Anyone with the link can leave a message. Nothing appears until you approve it under Responses.</p>
      </div>);
    case "together":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <Field id={f("p")} label="What to ask people for" value={c.prompt} max={200} onChange={(v) => set({ prompt: v })} />
        <p className="text-xs text-muted-rose">People add to this with an invite link (Share tab → Invite people, LLUVIA Plus). Nothing appears until you approve it under Responses.</p>
      </div>);
    case "invitation":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label htmlFor={f("d")} className="label">Date and time</label>
            <input id={f("d")} type="datetime-local" className="input" value={c.starts_at ?? ""} onChange={(e) => set({ starts_at: e.target.value || null })} /></div>
          <Field id={f("z")} label="Timezone" value={c.timezone} max={64} onChange={(v) => set({ timezone: v })} hint="For example Asia/Kolkata or Europe/London." />
        </div>
        <Field id={f("v")} label="Where" value={c.venue} max={200} area rows={2} onChange={(v) => set({ venue: v })} />
        <Field id={f("x")} label="Details" value={c.details} max={1000} area onChange={(v) => set({ details: v })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={f("dc")} label="Dress code (optional)" value={c.dress_code} max={80} onChange={(v) => set({ dress_code: v })} />
          <Field id={f("mu")} label="Map link (optional, https)" value={c.map_url ?? ""} max={500} onChange={(v) => set({ map_url: v.trim() || null })} placeholder="https://maps…" />
        </div>
      </div>);
    case "rsvp":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <Field id={f("q")} label="Question" value={c.question} max={200} onChange={(v) => set({ question: v })} />
        <div className="grid gap-3 sm:grid-cols-3">
          <div><label htmlFor={f("dl")} className="label">Reply by (optional)</label>
            <input id={f("dl")} type="date" className="input" value={c.deadline ?? ""} onChange={(e) => set({ deadline: e.target.value || null })} /></div>
          <label className="mt-7 flex items-center gap-2 text-sm"><input type="checkbox" checked={c.ask_guests} onChange={(e) => set({ ask_guests: e.target.checked })} />Ask about guests</label>
          {c.ask_guests && <div><label htmlFor={f("mg")} className="label">Most guests per reply</label>
            <input id={f("mg")} type="number" min={1} max={20} className="input" value={c.max_guests} onChange={(e) => set({ max_guests: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} /></div>}
        </div>
        <p className="text-xs text-muted-rose">Replies go only to you (under Responses). They are never shown on the page.</p>
      </div>);
    case "finale":
      return (<div className="space-y-3">
        <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
        <Field id={f("x")} label="Message" value={c.text} max={1000} area onChange={(v) => set({ text: v })} />
        <Choice id={f("e")} label="Effect" value={c.effect} options={EFFECTS} onChange={(v) => set({ effect: v })} />
      </div>);
  }
}

function LocalDateTime({ id, label, value, onChange }: { id: string; label: string; value: string | null; onChange: (v: string | null) => void }) {
  const local = value ? (() => { const d = new Date(value); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); })() : "";
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input id={id} type="datetime-local" className="input" value={local}
        onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} aria-describedby={`${id}-h`} />
      <p id={`${id}-h`} className="mt-1 text-xs text-muted-rose">In your timezone. Visitors see it in theirs.</p>
    </div>
  );
}

function AddPhoto({ id, media, onMedia, onAdd }: { id: string; media: Record<string, MediaRef>; onMedia: MediaSink; onAdd: (p: PhotoRef) => void }) {
  return <PhotoInput id={id} photo={null} media={media} onMedia={onMedia} label="Add a photo" onChange={(p) => p && onAdd(p)} />;
}

function GreetingForm({ c, set, f }: { c: Extract<MomentComponent, { type: "greeting" }>; set: (p: Record<string, unknown>) => void; f: (k: string) => string }) {
  const greetings = useGreetings({ limit: 30 });
  const usable = (greetings.data?.items ?? []).filter((g) => g.body.trim());
  return (
    <div className="space-y-3">
      {usable.length > 0 && (
        <div>
          <label htmlFor={f("from")} className="label">Copy a greeting from Wishes (optional)</label>
          <select id={f("from")} className="input" value="" onChange={(e) => { const g = usable.find((x) => x.id === e.target.value); if (g) set({ text: g.body.slice(0, 2000) }); }}>
            <option value="">Choose a greeting…</option>
            {usable.map((g) => <option key={g.id} value={g.id}>{(g.recipient_name ? `${g.recipient_name}: ` : "") + g.body.slice(0, 60)}</option>)}
          </select>
        </div>
      )}
      <Field id={f("x")} label="Greeting" value={c.text} max={2000} area rows={5} onChange={(v) => set({ text: v })} />
      <Field id={f("s")} label="Signed" value={c.signature} max={60} onChange={(v) => set({ signature: v })} />
    </div>
  );
}

function TimelineForm({ c, set, f, media, onMedia }: {
  c: Extract<MomentComponent, { type: "timeline" }>; set: (p: Record<string, unknown>) => void; f: (k: string) => string;
  media: Record<string, MediaRef>; onMedia: MediaSink;
}) {
  const [picking, setPicking] = useState(false);
  const memories = useMemories({ limit: 100 }, picking);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const addChosen = () => {
    const items = (memories.data?.items ?? []).filter((m) => chosen.has(m.id)).map((m) => ({
      date_label: m.happened_on ? new Date(`${m.happened_on}T00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "",
      title: m.title.slice(0, 80), text: m.body.slice(0, 500),
    }));
    set({ items: [...c.items, ...items].slice(0, 20) });
    setPicking(false); setChosen(new Set());
  };
  return (
    <div className="space-y-3">
      <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
      <ol className="space-y-3">
        {c.items.map((it, i) => {
          const upd = (patch: Partial<typeof it>) => set({ items: c.items.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
          return (
            <li key={i} className="space-y-2 rounded-lg border border-muted-rose/20 p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_2fr]">
                  <Field id={f(`d${i}`)} label="When" value={it.date_label} max={40} onChange={(v) => upd({ date_label: v })} placeholder="e.g. June 2019" />
                  <Field id={f(`t${i}`)} label="Moment" value={it.title} max={80} onChange={(v) => upd({ title: v })} />
                </div>
                <ListControls i={i} n={c.items.length} label={`moment ${i + 1}`} onMove={(d) => set({ items: move(c.items, i, d) })}
                  onRemove={() => set({ items: c.items.filter((_, k) => k !== i) })} />
              </div>
              <Field id={f(`x${i}`)} label="Story (optional)" value={it.text} max={500} area rows={2} onChange={(v) => upd({ text: v })} />
              <PhotoInput id={f(`p${i}`)} photo={it.photo} media={media} onMedia={onMedia} onChange={(p) => upd({ photo: p })} label="Photo (optional)" />
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap gap-2">
        {c.items.length < 20 && <button type="button" className="btn-secondary !px-4 !py-2 text-sm" onClick={() => set({ items: [...c.items, { date_label: "", title: "A moment", text: "" }] })}>+ Moment</button>}
        {c.items.length < 20 && <button type="button" className="btn-ghost text-sm" aria-expanded={picking} onClick={() => setPicking(!picking)}><Icons.heart className="h-4 w-4" />Add from Memories</button>}
      </div>
      {picking && (
        <div className="rounded-lg border border-muted-rose/20 p-3">
          <p className="text-sm text-charcoal/80">Choose memories to copy into the timeline. Only the title, details and date you pick are copied; the page doesn&apos;t link to your Memories.</p>
          {memories.isLoading ? <p className="mt-2 text-sm">Loading…</p> : (memories.data?.items.length ?? 0) === 0 ? (
            <p className="mt-2 text-sm text-muted-rose">No memories yet. <Link href="/app/memories" className="underline">Add some in Memories</Link>.</p>
          ) : (
            <ul className="mt-2 max-h-60 space-y-1 overflow-auto">
              {memories.data!.items.map((m) => (
                <li key={m.id}><label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" checked={chosen.has(m.id)} onChange={(e) => { const n = new Set(chosen); if (e.target.checked) n.add(m.id); else n.delete(m.id); setChosen(n); }} />
                  <span><span className="font-medium">{m.title}</span>{m.contact_name ? ` · ${m.contact_name}` : ""}</span>
                </label></li>
              ))}
            </ul>
          )}
          <button type="button" className="btn-primary mt-3 !px-4 !py-2 text-sm" disabled={chosen.size === 0} onClick={addChosen}>Copy {chosen.size || ""} into timeline</button>
        </div>
      )}
    </div>
  );
}

function AudioForm({ c, set, f, onMedia }: { c: Extract<MomentComponent, { type: "audio" }>; set: (p: Record<string, unknown>) => void;
  f: (k: string) => string; onMedia: MediaSink }) {
  const clips = useVoiceClips();
  return (
    <div className="space-y-3">
      <Field id={f("t")} label="Title" value={c.title} max={80} onChange={(v) => set({ title: v })} />
      <div>
        <label htmlFor={f("c")} className="label">Recording</label>
        <select id={f("c")} className="input" value={c.clip_id ?? ""} onChange={(e) => {
          const clip = clips.data?.find((x) => x.id === e.target.value);
          if (clip?.url) onMedia(clip.id, { url: clip.url, duration_ms: clip.duration_ms, mime_type: clip.mime_type, title: clip.title });
          set({ clip_id: e.target.value || null });
        }}>
          <option value="">Choose a recording…</option>
          {clips.data?.map((x) => <option key={x.id} value={x.id}>{x.title} ({x.kind === "music" ? "music" : x.source === "tts" ? "text-to-speech" : "voice"})</option>)}
        </select>
        <p className="mt-1 text-xs text-muted-rose">
          Record, upload or make voice greetings in <Link href="/app/wishes/voice" className="underline">Voice greetings</Link> (LLUVIA Plus).
          {clips.isError ? " " + (errorMessage(clips.error) ?? "") : ""}
        </p>
      </div>
    </div>
  );
}
