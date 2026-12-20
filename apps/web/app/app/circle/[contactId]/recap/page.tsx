"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FormError } from "@/components/auth/AuthShell";
import { DevNotice } from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { useEntitlements } from "@/lib/queries";

export default function RecapPage() {
  const { contactId } = useParams<{ contactId: string }>();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const ent = useEntitlements();
  const recap = useQuery({ queryKey: ["advanced", "recap", contactId, year], queryFn: () => api.replay.recap(contactId, year) });
  const story = useMutation({ mutationFn: () => api.replay.recapStory(contactId, year) });
  const r = recap.data;
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between print:hidden">
        <Link href={`/app/circle/${contactId}`} className="text-sm text-metallic-crimson hover:underline">← Back</Link>
        <div className="flex items-center gap-2">
          <label htmlFor="y" className="text-sm text-muted-rose">Year</label>
          <select id="y" className="input-sm" value={year} onChange={(e) => { setYear(Number(e.target.value)); story.reset(); }}>
            {Array.from({ length: 6 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button type="button" className="btn-ghost text-sm" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      <FormError message={errorMessage(recap.error)} />
      {r && (
        <article className="card space-y-6 p-8">
          <header>
            <p className="eyebrow">Your {r.year}</p>
            <h1 className="mt-2 font-display text-4xl text-deep-burgundy">With {r.contact_name}</h1>
            <p className="mt-2 text-sm text-muted-rose">From what you saved and made in LLUVIA — never from your diary.</p>
          </header>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[["Memories", r.memories.length], ["Greetings", r.greetings], ["Surprises", r.surprise_pages.length], ["Rituals kept", r.rituals_done]].map(([l, v]) => (
              <div key={l as string} className="rounded-xl bg-soft-blush/50 p-3 text-center"><dt className="text-xs text-muted-rose">{l}</dt><dd className="font-display text-3xl text-deep-burgundy">{v}</dd></div>
            ))}
          </dl>
          {r.memories.length > 0 && (
            <section><h2 className="font-display text-2xl text-deep-burgundy">Moments</h2>
              <ul className="mt-2 space-y-2">{r.memories.map((m) => <li key={m.id}><p className="font-medium">{m.title}</p>{m.body && <p className="text-sm text-charcoal/80">{m.body}</p>}</li>)}</ul></section>
          )}
          {(r.surprise_pages.length > 0 || r.gifts_given.length > 0) && (
            <section><h2 className="font-display text-2xl text-deep-burgundy">Celebrations</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {r.surprise_pages.map((p) => <li key={`p-${p}`}>Surprise page: {p}</li>)}
                {r.gifts_given.map((g) => <li key={`g-${g}`}>Gift: {g}</li>)}
              </ul></section>
          )}
          {r.memories.length + r.greetings + r.surprise_pages.length + r.gifts_given.length + r.rituals_done === 0 && (
            <p className="text-charcoal/75">Nothing recorded for {r.year} yet.</p>
          )}
          <section className="space-y-2 print:hidden">
            {ent.data?.features.advanced_memory ? (
              <>
                <button type="button" className="btn-secondary !px-4 !py-2 text-sm" disabled={story.isPending} onClick={() => story.mutate()}>{story.isPending ? "Writing…" : "Write it as a short story"}</button>
                <p className="text-xs text-muted-rose">Uses only memories AI may use for this person, and 1 AI assistance.</p>
              </>
            ) : <p className="text-sm text-muted-rose">A written story of your year together is part of <Link href="/app/settings/billing" className="underline">LLUVIA Plus</Link>.</p>}
            <FormError message={errorMessage(story.error)} />
          </section>
          {story.data && (
            <section className="space-y-2">
              <DevNotice notice={story.data.notice} />
              <p className="whitespace-pre-line border-l-2 border-metallic-rose-gold/60 pl-4 leading-relaxed"><span className="sr-only">Generated story: </span>{story.data.story}</p>
            </section>
          )}
        </article>
      )}
    </div>
  );
}
