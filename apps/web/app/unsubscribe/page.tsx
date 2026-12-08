"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import type { Unsubscribe } from "@lluvia/contracts";
import { AuthShell, FormError } from "@/components/auth/AuthShell";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";

function UnsubscribeBody() {
  const token = useSearchParams().get("t") ?? "";
  const [info, setInfo] = useState<Unsubscribe | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) return;
    api.public.unsubscribeInfo(token).then(setInfo, setError);
  }, [token]);

  if (!token) return <p className="text-charcoal/80">This link is incomplete. Open it straight from the message you received.</p>;
  if (error && !info) return <FormError message={errorMessage(error)} />;
  if (!info) return <p role="status" className="text-muted-rose">Checking the link…</p>;
  const where = info.channel === "email" ? "emails" : "WhatsApp messages";
  return (
    <div className="space-y-5">
      {info.unsubscribed ? (
        <p role="status" className="rounded-lg bg-[#EAF6EE] px-4 py-3 text-[#1B6B3A]">
          Done. {info.address_hint} won&apos;t receive greeting {where} sent through LLUVIA.
        </p>
      ) : (
        <>
          <p className="text-charcoal/80">
            Stop greeting {where} sent through LLUVIA to <strong>{info.address_hint}</strong>? This applies to everyone who uses LLUVIA.
          </p>
          <button type="button" className="btn-primary" disabled={busy}
            onClick={async () => {
              setBusy(true);
              try { setInfo(await api.public.unsubscribe(token)); setError(null); } catch (e) { setError(e); } finally { setBusy(false); }
            }}>
            {busy ? "Unsubscribing…" : "Unsubscribe"}
          </button>
          <FormError message={errorMessage(error)} />
        </>
      )}
      <p className="text-sm text-muted-rose">LLUVIA sends greetings on behalf of people who know you. <Link href="/privacy" className="underline">Privacy</Link></p>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <AuthShell title="Unsubscribe" subtitle="Choose what reaches you.">
      <Suspense fallback={null}><UnsubscribeBody /></Suspense>
    </AuthShell>
  );
}
