"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { PublicGift } from "@lluvia/contracts";
import { GiftArt, GiftRevealCard } from "@/components/gifts/GiftReveal";
import { ReportLink } from "@/components/public/ReportLink";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";

export default function GiftPage() {
  const { slug } = useParams<{ slug: string }>();
  const [gift, setGift] = useState<PublicGift | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api.public.gift(slug).then(setGift, (e) => setError(errorMessage(e))); }, [slug]);

  if (error) {
    return (
      <main className="moment-rose moment-page flex min-h-screen items-center justify-center px-4">
        <div className="moment-surface max-w-md rounded-2xl px-8 py-10 text-center">
          <h1 className="font-display text-3xl">Gift not found</h1>
          <p className="mt-4">The link may be wrong, or the sender stopped sharing it.</p>
          <Link href="/" className="moment-btn mt-6">About LLUVIA</Link>
        </div>
      </main>
    );
  }
  if (!gift) return <main className="moment-rose moment-page flex min-h-screen items-center justify-center"><p role="status">Opening…</p></main>;
  if (gift.state === "locked") {
    return (
      <main className="moment-rose moment-page flex min-h-screen flex-col items-center justify-center px-4 text-center">
        <p className="text-sm uppercase tracking-[0.2em]" style={{ color: "var(--m-muted)" }}>For {gift.recipient_name}</p>
        <h1 className="mt-2 font-display text-4xl">{gift.sender_name} sent you something</h1>
        <div className="mt-8"><GiftArt kind={gift.kind} style={gift.style} open={false} /></div>
        <p className="mt-6">It can be opened {gift.reveal_at ? new Date(gift.reveal_at).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" }) : "soon"}.</p>
      </main>
    );
  }
  return (
    <main className="moment-rose moment-page min-h-screen">
      <GiftRevealCard kind={gift.kind} style={gift.style} recipient={gift.recipient_name} sender={gift.sender_name}
        message={gift.message} photoUrl={gift.photo_url} audioUrl={gift.audio_url}
        onOpen={() => void api.public.giftOpened(slug).catch(() => undefined)} />
      <footer className="moment-rose moment-page px-4 pb-10 text-center text-sm" style={{ color: "var(--m-muted)" }}>
        <p>Opening this lets {gift.sender_name} see that the gift was opened, unless your browser asks sites not to track you.</p>
        <p className="mt-2">Made with <Link href="/" className="underline">LLUVIA</Link> · <ReportLink target="gift" refValue={slug} /></p>
      </footer>
    </main>
  );
}
