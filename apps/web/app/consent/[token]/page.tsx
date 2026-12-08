"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { PublicConsent } from "@lluvia/contracts";
import { AuthShell, FormError } from "@/components/auth/AuthShell";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";

export default function ConsentPage() {
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<PublicConsent | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api.public.consent(token).then(setInfo, setError); }, [token]);

  const decide = async (decision: "grant" | "decline" | "revoke") => {
    setBusy(true);
    try { setInfo(await api.public.decideConsent(token, decision)); setError(null); } catch (e) { setError(e); } finally { setBusy(false); }
  };

  return (
    <AuthShell title="Greetings on WhatsApp" subtitle="You decide who can send you greetings through LLUVIA.">
      {!info ? (error ? <FormError message={errorMessage(error)} /> : <p role="status" className="text-muted-rose">Loading…</p>) : (
        <div className="space-y-5 text-charcoal/85">
          <p>
            <strong>{info.sender_name}</strong> would like to send you occasional greetings (like birthday wishes) on WhatsApp at {info.phone_hint}.
            They&apos;d come from <strong>{info.business_sender}&apos;s WhatsApp business number</strong>, clearly marked as from {info.sender_name} — not from their personal account.
          </p>
          {info.status === "granted" ? (
            <>
              <p role="status" className="rounded-lg bg-[#EAF6EE] px-4 py-3 text-[#1B6B3A]">You&apos;ve agreed. Reply STOP on WhatsApp at any time to stop.</p>
              <button type="button" className="btn-secondary" disabled={busy} onClick={() => decide("revoke")}>Stop these messages</button>
            </>
          ) : info.expired ? (
            <p className="rounded-lg bg-[#FFF4E5] px-4 py-3 text-[#8A4B00]">This request has expired. {info.sender_name} can send you a new one.</p>
          ) : info.status === "declined" || info.status === "revoked" ? (
            <p role="status" className="rounded-lg bg-soft-blush/60 px-4 py-3">You&apos;ve said no. Nothing will be sent to you through LLUVIA by {info.sender_name}.</p>
          ) : info.confirm_method === "whatsapp_message" ? (
            <div className="space-y-4">
              <p>To agree, send this code to LLUVIA on WhatsApp <strong>from your own number</strong>. That&apos;s how we know it&apos;s really you.</p>
              <p className="rounded-lg bg-soft-blush/60 px-4 py-3 text-center font-mono text-2xl tracking-[0.3em] text-deep-burgundy">JOIN {info.code}</p>
              {info.whatsapp_link ? (
                <a href={info.whatsapp_link} className="btn-primary" target="_blank" rel="noopener noreferrer">Open WhatsApp<span className="sr-only"> (opens WhatsApp)</span></a>
              ) : (
                <p className="text-sm text-muted-rose">LLUVIA&apos;s WhatsApp number isn&apos;t available right now. Please try again later.</p>
              )}
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => decide("decline")}>No thanks</button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="rounded-lg border border-metallic-rose-gold/50 bg-soft-blush/60 px-4 py-3 text-sm text-deep-burgundy">
                <strong>Development simulation.</strong> No WhatsApp business sender is connected, so agreeing here only records a test consent. Nothing is sent to WhatsApp.
              </p>
              <div className="flex gap-3">
                <button type="button" className="btn-primary" disabled={busy} onClick={() => decide("grant")}>Agree (simulation)</button>
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => decide("decline")}>No thanks</button>
              </div>
            </div>
          )}
          <FormError message={info && error ? errorMessage(error) : null} />
          <p className="text-sm text-muted-rose">We only use your number for greetings from {info.sender_name}. <Link href="/privacy" className="underline">Privacy</Link></p>
        </div>
      )}
    </AuthShell>
  );
}
