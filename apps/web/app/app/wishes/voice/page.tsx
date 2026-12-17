"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { newIdempotencyKey } from "@lluvia/api-client";
import type { VoiceClip } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, useVoiceClips, useVoiceStatus } from "@/lib/queries";

const fmt = (ms: number | null) => (ms == null ? "" : `${Math.floor(ms / 60000)}:${String(Math.round(ms / 1000) % 60).padStart(2, "0")}`);
const EXT: Record<string, string> = { "audio/mpeg": "mp3", "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/wav": "wav", "audio/aac": "aac" };

function TextToSpeech() {
  const qc = useQueryClient();
  const st = useVoiceStatus().data!;
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [language, setLanguage] = useState("en");
  const [voice, setVoice] = useState<"female" | "male">("female");
  const [rate, setRate] = useState(1);
  const key = useRef<string | null>(null);
  const make = useMutation({
    mutationFn: () => { key.current ??= newIdempotencyKey(); return api.voice.tts({ title: title.trim() || "Voice greeting", text: text.trim(), language, voice, speaking_rate: rate }, key.current); },
    onSuccess: () => { key.current = null; setText(""); setTitle(""); void invalidateCelebrations(qc); },
    onError: (e) => { if ((e as { status?: number }).status) key.current = null; },
  });
  if (!st.tts_available) {
    return <p className="text-charcoal/80">Text-to-speech isn&apos;t set up on this server yet, so it can&apos;t make a voice from text. You can record or upload a voice message below.</p>;
  }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); make.mutate(); }}>
      <div><label htmlFor="t-title" className="label">Title</label><input id="t-title" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Birthday wish for Amma" /></div>
      <div><label htmlFor="t-text" className="label">What should be said</label>
        <textarea id="t-text" className="input" rows={4} maxLength={1500} required value={text} onChange={(e) => setText(e.target.value)} />
        <p className="mt-1 text-xs text-muted-rose">{text.length}/1500 characters. Write it in the language you choose — it reads the text, it doesn&apos;t translate.</p></div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div><label htmlFor="t-lang" className="label">Language</label>
          <select id="t-lang" className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>{st.languages.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></div>
        <div><label htmlFor="t-voice" className="label">Voice</label>
          <select id="t-voice" className="input" value={voice} onChange={(e) => setVoice(e.target.value as "female" | "male")}><option value="female">Female</option><option value="male">Male</option></select></div>
        <div><label htmlFor="t-rate" className="label">Speed: {rate.toFixed(2)}×</label>
          <input id="t-rate" type="range" min={0.75} max={1.25} step={0.05} value={rate} onChange={(e) => setRate(Number(e.target.value))} className="w-full" /></div>
      </div>
      <FormError message={errorMessage(make.error)} />
      <button type="submit" className="btn-primary" disabled={make.isPending || !text.trim()}>{make.isPending ? "Making the voice…" : "Make voice greeting"}</button>
      <p className="text-xs text-muted-rose">Made with Google Cloud Text-to-Speech. Uses 1 of {st.usage.limit} this month ({st.usage.used} used). Standard voices only — LLUVIA never copies anyone&apos;s real voice. Listen to the result below and delete it if it isn&apos;t right.</p>
    </form>
  );
}

function Recorder() {
  const qc = useQueryClient();
  const [state, setState] = useState<"idle" | "recording" | "done">("idle");
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [ms, setMs] = useState(0);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); rec.current?.stream.getTracks().forEach((t) => t.stop()); if (tick.current) clearInterval(tick.current); }, [url]);
  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const b = new Blob(chunks, { type: (r.mimeType || "audio/webm").split(";")[0] });
        setBlob(b); setUrl(URL.createObjectURL(b)); setState("done");
        if (tick.current) clearInterval(tick.current);
      };
      rec.current = r; r.start(); started.current = Date.now(); setMs(0); setState("recording");
      tick.current = setInterval(() => { const t = Date.now() - started.current; setMs(t); if (t > 10 * 60_000) r.stop(); }, 250);
    } catch { setError("The microphone isn't available. Check your browser's permission for this site, or upload a recording instead."); }
  };
  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      const type = blob!.type || "audio/webm";
      form.append("file", new File([blob!], `recording.${EXT[type] ?? "webm"}`, { type }));
      form.append("title", title.trim() || "Voice message");
      form.append("source", "recording");
      form.append("duration_ms", String(ms));
      return api.voice.upload(form);
    },
    onSuccess: () => { setBlob(null); setUrl(null); setState("idle"); setTitle(""); void invalidateCelebrations(qc); },
  });
  return (
    <div className="space-y-3">
      {state === "recording" ? (
        <div className="flex items-center gap-4">
          <span className="inline-flex h-3 w-3 animate-pulse rounded-full bg-[#C1121F]" aria-hidden="true" />
          <span className="font-mono text-lg tabular-nums" aria-live="off">{fmt(ms)}</span>
          <button type="button" className="btn-primary !py-2" onClick={() => rec.current?.stop()}><Icons.pause className="h-4 w-4" />Stop</button>
          <span className="sr-only" role="status">Recording</span>
        </div>
      ) : (
        <button type="button" className="btn-secondary" onClick={start}>{state === "done" ? "Record again" : "Start recording"}</button>
      )}
      {error && <p role="alert" className="text-sm text-[#A30E19]">{error}</p>}
      {state === "done" && url && (
        <form className="space-y-3 rounded-lg bg-soft-blush/40 p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <audio controls src={url} className="w-full" />
          <div><label htmlFor="r-title" className="label">Title</label><input id="r-title" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Voice message" /></div>
          <FormError message={errorMessage(save.error)} />
          <button type="submit" className="btn-primary !py-2" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save recording"}</button>
        </form>
      )}
      <p className="text-xs text-muted-rose">Recorded in your browser; saved only when you press Save. Up to 10 minutes and 10 MB.</p>
    </div>
  );
}

function Upload() {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<"voice" | "music">("voice");
  const [rights, setRights] = useState(false);
  const up = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append("file", file!); form.append("title", title.trim() || file!.name.slice(0, 80)); form.append("kind", kind);
      form.append("source", "upload"); if (kind === "music") form.append("rights_confirmed", String(rights));
      return api.voice.upload(form);
    },
    onSuccess: () => { setFile(null); setTitle(""); setRights(false); void invalidateCelebrations(qc); },
  });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); up.mutate(); }}>
      <div><label htmlFor="u-file" className="label">Audio file</label>
        <input id="u-file" type="file" accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/ogg,audio/webm" className="block text-sm"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="u-title" className="label">Title</label><input id="u-title" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><label htmlFor="u-kind" className="label">This is</label>
          <select id="u-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as "voice" | "music")}><option value="voice">A voice message</option><option value="music">Music</option></select></div>
      </div>
      {kind === "music" && (
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={rights} onChange={(e) => setRights(e.target.checked)} />
          <span>I made this music or have the right to share it. (Music you only have for personal listening usually can&apos;t be shared on a web page.)</span></label>
      )}
      <FormError message={errorMessage(up.error)} />
      <button type="submit" className="btn-secondary" disabled={!file || up.isPending || (kind === "music" && !rights)}>{up.isPending ? "Uploading…" : "Upload"}</button>
    </form>
  );
}

function Library() {
  const qc = useQueryClient();
  const clips = useVoiceClips();
  const [deleting, setDeleting] = useState<VoiceClip | null>(null);
  const remove = useMutation({ mutationFn: (id: string) => api.voice.remove(id), onSuccess: () => { setDeleting(null); void invalidateCelebrations(qc); } });
  const download = async (c: VoiceClip) => {
    const b = await (await fetch(c.url!)).blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b); a.download = `${c.title.replace(/[^\w\- ]+/g, "").trim() || "voice"}.${EXT[b.type] ?? "audio"}`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const share = async (c: VoiceClip) => {
    const b = await (await fetch(c.url!)).blob();
    const f = new File([b], `${c.title}.${EXT[b.type] ?? "audio"}`, { type: b.type });
    if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: c.title }).catch(() => undefined);
  };
  const canShareFiles = typeof navigator !== "undefined" && typeof navigator.canShare === "function";
  return (
    <section aria-labelledby="lib-h" className="space-y-3">
      <h2 id="lib-h" className="font-display text-2xl text-deep-burgundy">Your recordings</h2>
      <FormError message={errorMessage(clips.error ?? remove.error)} />
      {clips.data?.length === 0 && <p className="text-sm text-muted-rose">Nothing yet.</p>}
      <ul className="space-y-3">
        {clips.data?.map((c) => (
          <li key={c.id} className="card space-y-2 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium text-deep-burgundy">{c.title}</p>
                <p className="text-sm text-muted-rose">{c.kind === "music" ? "Music" : c.source === "tts" ? `Text-to-speech · ${c.language} · ${c.voice}` : c.source === "recording" ? "Recording" : "Uploaded"}{c.duration_ms ? ` · ${fmt(c.duration_ms)}` : ""} · {new Date(c.created_at).toLocaleDateString()}</p>
              </div>
              <div className="flex gap-1">
                {c.url && <button type="button" className="btn-ghost !px-3 !py-1 text-sm" onClick={() => void download(c)}><Icons.download className="h-4 w-4" />Download</button>}
                {c.url && canShareFiles && <button type="button" className="btn-ghost !px-3 !py-1 text-sm" onClick={() => void share(c)}><Icons.share className="h-4 w-4" />Share</button>}
                <button type="button" className="btn-ghost !px-2 !py-1 text-[#A30E19]" aria-label={`Delete ${c.title}`} onClick={() => setDeleting(c)}><Icons.trash className="h-4 w-4" /></button>
              </div>
            </div>
            {c.url ? <audio controls preload="none" src={c.url} className="w-full" /> : <p className="text-sm text-muted-rose">The audio file isn&apos;t available.</p>}
            {c.text && <p className="text-sm text-charcoal/75">“{c.text}”</p>}
          </li>
        ))}
      </ul>
      <ConfirmDialog open={deleting !== null} danger busy={remove.isPending} title={`Delete “${deleting?.title}”?`} confirmLabel="Delete"
        body="The audio file is deleted. Surprise pages and gifts that use it will show that the recording isn't available."
        onConfirm={() => deleting && remove.mutate(deleting.id)} onCancel={() => setDeleting(null)} />
    </section>
  );
}

export default function VoicePage() {
  const status = useVoiceStatus();
  const st = status.data;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <Link href="/app/wishes" className="text-sm text-metallic-crimson hover:underline">← Wishes</Link>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Voice greetings</h1>
        <p className="mt-2 text-charcoal/75">Record your own voice, upload audio, or turn text into speech. Use them in surprise pages and virtual gifts, or download and share them.</p>
        {st && <p className="mt-1 text-sm text-muted-rose">Photos and recordings for celebrations: {st.media_used} of {st.media_limit}.</p>}
      </header>
      <FormError message={errorMessage(status.error)} />
      {!st ? <div className="h-40 animate-pulse rounded-xl bg-soft-blush/50" /> : !st.on_plan ? (
        <div className="card p-8 text-center">
          <p className="font-display text-2xl text-deep-burgundy">Voice greetings are part of LLUVIA Plus</p>
          <Link href="/app/settings#plan" className="btn-secondary mt-6">See plans</Link>
        </div>
      ) : (
        <>
          <section aria-labelledby="tts-h" className="card space-y-3 p-6"><h2 id="tts-h" className="font-display text-2xl text-deep-burgundy">From text</h2><TextToSpeech /></section>
          <div className="grid gap-6 md:grid-cols-2">
            <section aria-labelledby="rec-h" className="card space-y-3 p-6"><h2 id="rec-h" className="font-display text-2xl text-deep-burgundy">Record</h2><Recorder /></section>
            <section aria-labelledby="up-h" className="card space-y-3 p-6"><h2 id="up-h" className="font-display text-2xl text-deep-burgundy">Upload</h2><Upload /></section>
          </div>
          <Library />
        </>
      )}
    </div>
  );
}
