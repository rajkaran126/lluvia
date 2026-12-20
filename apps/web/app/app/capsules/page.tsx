"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { describeSummary } from "@/lib/capsules";
import { errorMessage } from "@/lib/circle";
import { invalidateAdvanced, useCapsules, useEntitlements } from "@/lib/queries";

export default function CapsulesPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const ent = useEntitlements();
  const caps = useCapsules();
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [audience, setAudience] = useState<"private" | "shared">("private");
  const create = useMutation({
    mutationFn: () => api.capsules.create({ title: title.trim(), audience, unlock_at: new Date(when).toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
    onSuccess: (c) => { void invalidateAdvanced(qc); router.push(`/app/capsules/${c.id}`); },
  });
  const onPlan = ent.data?.features.time_capsules;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <p className="eyebrow">LLUVIA Time Capsules</p>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Open it later</h1>
        <p className="mt-2 max-w-2xl text-charcoal/75">
          Put letters, photos, voice notes, short videos and memories away until a date you choose — for yourself, or to
          share by link. Once sealed, not even you can see inside until it opens.
        </p>
        <p className="mt-2 max-w-2xl text-sm text-muted-rose">
          The server keeps it closed until the opening time. That&apos;s an access rule, not unbreakable encryption: someone
          with direct access to LLUVIA&apos;s database could read it.
        </p>
      </header>

      {ent.data && !onPlan ? (
        <div className="card p-8 text-center">
          <p className="font-display text-2xl text-deep-burgundy">Time capsules are part of LLUVIA Plus</p>
          <Link href="/app/settings/billing" className="btn-secondary mt-6">See plans</Link>
        </div>
      ) : (
        <form className="card grid gap-4 p-6 sm:grid-cols-[2fr_1.4fr_1fr_auto] sm:items-end" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <div><label htmlFor="c-title" className="label">Name</label>
            <input id="c-title" className="input" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="For my 40th birthday" /></div>
          <div><label htmlFor="c-when" className="label">Opens on</label>
            <input id="c-when" type="datetime-local" required className="input" value={when} onChange={(e) => setWhen(e.target.value)} /></div>
          <div><label htmlFor="c-aud" className="label">For</label>
            <select id="c-aud" className="input" value={audience} onChange={(e) => setAudience(e.target.value as "private" | "shared")}>
              <option value="private">Me</option><option value="shared">Someone else</option></select></div>
          <button type="submit" className="btn-primary" disabled={create.isPending || !title.trim() || !when}><Icons.plus className="h-4 w-4" />Create</button>
          <div className="sm:col-span-4"><FormError message={errorMessage(create.error)} /></div>
        </form>
      )}

      <FormError message={errorMessage(caps.error)} />
      <ul className="grid gap-4 sm:grid-cols-2">
        {caps.data?.map((c) => (
          <li key={c.id}>
            <Link href={`/app/capsules/${c.id}`} className="card block p-5 transition hover:-translate-y-0.5">
              <div className="flex items-start justify-between gap-2">
                <p className="font-display text-xl text-deep-burgundy">{c.title}</p>
                <span className={c.is_open ? "chip-strong" : c.status === "sealed" ? "chip" : "chip-muted"}>
                  {c.is_open ? "Open" : c.status === "sealed" ? <><Icons.lock className="h-3 w-3" />Sealed</> : "Draft"}</span>
              </div>
              <p className="mt-1 text-sm text-muted-rose">
                {c.is_open ? "Opened" : "Opens"} {new Date(c.unlock_at).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" })}
                {c.audience === "shared" && c.recipient_name ? ` · for ${c.recipient_name}` : ""}
              </p>
              <p className="mt-2 text-sm text-charcoal/80">{describeSummary(c.summary)}</p>
            </Link>
          </li>
        ))}
      </ul>
      {caps.data?.length === 0 && onPlan && <p className="text-charcoal/70">No capsules yet.</p>}
    </div>
  );
}
