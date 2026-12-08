"use client";

/**
 * Voice diary recorder (spec §13.6): record, pause/resume, play back, then add to the entry.
 * Audio stays on the device until you add it; nothing is sent for transcription.
 */
import { useEffect, useRef, useState } from "react";
import { formatDuration } from "@/lib/journal";
import { MAX_AUDIO_BYTES, preferredAudioType } from "@/lib/journalMedia";

const MAX_MS = 30 * 60 * 1000;

export function VoiceRecorder({ open, onClose, onAdd }: {
  open: boolean;
  onClose: () => void;
  onAdd: (blob: Blob, durationMs: number, mimeType: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const started = useRef(0);
  const elapsedBefore = useRef(0);
  const [state, setState] = useState<"idle" | "recording" | "paused" | "done">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<{ blob: Blob; url: string; ms: number; type: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (state !== "recording") return;
    const t = setInterval(() => {
      const ms = elapsedBefore.current + Date.now() - started.current;
      setElapsed(ms);
      if (ms >= MAX_MS) stopRef.current();
    }, 250);
    return () => clearInterval(t);
  }, [state]);

  const release = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };

  const reset = () => {
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    release();
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    setState("idle");
    setElapsed(0);
    elapsedBefore.current = 0;
    setError(null);
  };

  const close = () => { reset(); onClose(); };

  const start = async () => {
    setError(null);
    const type = preferredAudioType();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser can't record audio. Try the LLUVIA mobile app or another browser.");
      return;
    }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("LLUVIA needs microphone access to record. You can allow it in your browser's site settings.");
      return;
    }
    const rec = new MediaRecorder(stream.current, type ? { mimeType: type } : undefined);
    chunks.current = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    rec.onstop = () => {
      release();
      const mime = (rec.mimeType || type || "audio/webm").split(";")[0];
      const blob = new Blob(chunks.current, { type: mime });
      const ms = elapsedBefore.current;
      if (blob.size > MAX_AUDIO_BYTES) {
        setError("That recording is larger than 50 MB. Try a shorter one.");
        setState("idle");
        return;
      }
      setResult({ blob, url: URL.createObjectURL(blob), ms: Math.min(ms, MAX_MS), type: mime });
      setState("done");
    };
    recorder.current = rec;
    rec.start(1000);
    started.current = Date.now();
    elapsedBefore.current = 0;
    setState("recording");
  };

  const pause = () => {
    recorder.current?.pause();
    elapsedBefore.current += Date.now() - started.current;
    setState("paused");
  };
  const resume = () => {
    recorder.current?.resume();
    started.current = Date.now();
    setState("recording");
  };
  const stop = () => {
    if (recorder.current?.state === "recording") elapsedBefore.current += Date.now() - started.current;
    started.current = 0;
    recorder.current?.stop();
  };
  const stopRef = useRef(stop);
  stopRef.current = stop;

  return (
    <dialog ref={dialog} aria-labelledby="rec-title" onCancel={(e) => { e.preventDefault(); close(); }}
      className="w-[min(92vw,420px)] rounded-xl border border-muted-rose/10 bg-white p-0 shadow-elevated backdrop:bg-deep-burgundy/30">
      <div className="space-y-5 p-6">
        <h2 id="rec-title" className="font-display text-2xl text-deep-burgundy">Voice note</h2>
        <p className="text-sm text-muted-rose">Up to 30 minutes. It stays private to your journal and isn&apos;t transcribed automatically.</p>
        <p className="text-center font-display text-4xl tabular-nums text-deep-burgundy" aria-live="off">
          {formatDuration(state === "done" && result ? result.ms : elapsed)}
        </p>
        <p role="status" className="text-center text-sm text-muted-rose">
          {state === "recording" ? "Recording…" : state === "paused" ? "Paused" : state === "done" ? "Listen back, then add it." : ""}
        </p>
        {error && <p role="alert" className="rounded-md bg-[#FFF1F2] px-3 py-2 text-sm text-[#A30E19]">{error}</p>}
        {result && <audio controls src={result.url} className="w-full" aria-label="Recording preview" />}
        <div className="flex flex-wrap justify-center gap-3">
          {state === "idle" && <button type="button" className="btn-primary" onClick={start}>● Start recording</button>}
          {state === "recording" && <>
            <button type="button" className="btn-secondary" onClick={pause}>Pause</button>
            <button type="button" className="btn-primary" onClick={stop}>Stop</button>
          </>}
          {state === "paused" && <>
            <button type="button" className="btn-secondary" onClick={resume}>Resume</button>
            <button type="button" className="btn-primary" onClick={stop}>Stop</button>
          </>}
          {state === "done" && result && <>
            <button type="button" className="btn-ghost" onClick={reset}>Record again</button>
            <button type="button" className="btn-primary" onClick={() => { onAdd(result.blob, result.ms, result.type); close(); }}>
              Add to entry
            </button>
          </>}
        </div>
        <div className="flex justify-end">
          <button type="button" className="btn-ghost" onClick={close}>Cancel</button>
        </div>
      </div>
    </dialog>
  );
}
