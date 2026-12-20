"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { PublicTogether } from "@lluvia/contracts";
import { ReportLink } from "@/components/public/ReportLink";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";

/** Someone invited you to add to a surprise. No account needed; the creator approves what appears. */
export default function TogetherPage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<PublicTogether | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { api.public.together(token).then(setInfo, (e) => setError(errorMessage(e))); }, [token]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setSendError(null);
    try {
      const form = new FormData();
      form.append("name", name.trim()); form.append("message", message.trim()); form.append("website", website);
      if (file) form.append("file", file);
      setDone((await api.public.contributeTogether(token, form)).message);
    } catch (err) { setSendError(errorMessage(err)); } finally { setBusy(false); }
  };

  return (
    <main className="moment-rose moment-page flex min-h-screen items-center justify-center px-4 py-12">
      <div className="moment-surface w-full max-w-lg rounded-2xl px-6 py-8 sm:px-10">
        {error ? (
          <><h1 className="font-display text-3xl">This invitation has ended</h1><p className="mt-4">{error}</p></>
        ) : !info ? <p role="status">Loading…</p> : done ? (
          <div className="text-center" role="status">
            <h1 className="font-display text-3xl">Thank you!</h1>
            <p className="mt-4">{done}</p>
            <button type="button" className="moment-btn-outline mt-6" onClick={() => { setDone(null); setMessage(""); setFile(null); }}>Add another</button>
          </div>
        ) : (
          <form onSubmit={send} className="space-y-4">
            <div className="text-center">
              <p className="text-sm uppercase tracking-[0.2em]" style={{ color: "var(--m-muted)" }}>{info.from_name ? `${info.from_name} invited you` : "You're invited"}</p>
              <h1 className="mt-2 font-display text-3xl">{info.section_title}</h1>
              {info.prompt && <p className="mt-2" style={{ color: "var(--m-muted)" }}>{info.prompt}</p>}
            </div>
            <div><label htmlFor="t-name" className="mb-1 block text-sm font-medium">Your name</label>
              <input id="t-name" className="moment-input" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div><label htmlFor="t-msg" className="mb-1 block text-sm font-medium">Message</label>
              <textarea id="t-msg" className="moment-input" rows={4} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} /></div>
            <div>
              <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic" className="sr-only" aria-label="Choose a photo"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              <button type="button" className="moment-btn-outline" onClick={() => input.current?.click()}>{file ? `Photo: ${file.name}` : "Add a photo (optional)"}</button>
              <p className="mt-1 text-xs" style={{ color: "var(--m-muted)" }}>Location details are removed from photos.</p>
            </div>
            <div className="hidden" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></label></div>
            {sendError && <p role="alert" className="text-sm">{sendError}</p>}
            <button type="submit" className="moment-btn w-full" disabled={busy || !name.trim() || (!message.trim() && !file)}>{busy ? "Sending…" : "Add it"}</button>
            <p className="text-xs" style={{ color: "var(--m-muted)" }}>Only the person who invited you sees it until they approve it. Your name is shown with what you add.</p>
          </form>
        )}
        <p className="mt-6 text-center text-xs" style={{ color: "var(--m-muted)" }}>Made with <Link href="/" className="underline">LLUVIA</Link> · <ReportLink target="together" refValue={token} /></p>
      </div>
    </main>
  );
}
