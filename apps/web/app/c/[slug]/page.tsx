"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { PublicCapsule } from "@lluvia/contracts";
import { CapsuleItems } from "@/components/capsules/CapsuleItems";
import { ReportLink } from "@/components/public/ReportLink";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";

export default function SharedCapsulePage() {
  const { slug } = useParams<{ slug: string }>();
  const [c, setC] = useState<PublicCapsule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { api.public.capsule(slug).then(setC, (e) => setError(errorMessage(e))); }, [slug]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = c?.state === "locked" ? Math.max(0, new Date(c.unlock_at).getTime() - now) : 0;
  useEffect(() => { if (c?.state === "locked" && left === 0) window.location.reload(); }, [c, left]);

  if (error) {
    return (
      <main className="moment-pearl moment-page flex min-h-screen items-center justify-center px-4">
        <div className="moment-surface max-w-md rounded-2xl px-8 py-10 text-center">
          <h1 className="font-display text-3xl">Time capsule not found</h1>
          <p className="mt-4">The link may be wrong, or the person who made it deleted it.</p>
          <Link href="/" className="moment-btn mt-6">About LLUVIA</Link>
        </div>
      </main>
    );
  }
  if (!c) return <main className="moment-pearl moment-page flex min-h-screen items-center justify-center"><p role="status">Opening…</p></main>;
  const d = Math.floor(left / 86_400_000), h = Math.floor(left / 3_600_000) % 24, m = Math.floor(left / 60_000) % 60;
  return (
    <main className={`moment-${c.theme} moment-page min-h-screen px-4 py-12`}>
      <div className="mx-auto max-w-2xl space-y-6">
        <header className="text-center">
          {c.recipient_name && <p className="text-sm uppercase tracking-[0.2em]" style={{ color: "var(--m-muted)" }}>For {c.recipient_name}</p>}
          <h1 className="mt-2 font-display text-4xl">{c.title}</h1>
          {c.sender_name && <p className="mt-2" style={{ color: "var(--m-muted)" }}>From {c.sender_name}</p>}
        </header>
        {c.state === "locked" ? (
          <section className="moment-surface rounded-2xl px-6 py-10 text-center">
            <p>This time capsule opens {new Date(c.unlock_at).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })}.</p>
            <p className="mt-4 font-display text-3xl tabular-nums" aria-live="off">{d}d {h}h {m}m</p>
            <p className="mt-4 text-sm" style={{ color: "var(--m-muted)" }}>Keep this link and come back then.</p>
          </section>
        ) : <CapsuleItems items={c.items ?? []} />}
        <p className="text-center text-sm" style={{ color: "var(--m-muted)" }}>Made with <Link href="/" className="underline">LLUVIA</Link> · <ReportLink target="capsule" refValue={slug} /></p>
      </div>
    </main>
  );
}
