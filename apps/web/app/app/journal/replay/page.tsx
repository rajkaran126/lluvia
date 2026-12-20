"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LifeReplay } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { DevNotice } from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateAdvanced, queryKeys, useEntitlements } from "@/lib/queries";

type View = "recap" | "timeline" | "scrapbook";
const fmt = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { day: "numeric", month: "long" });

function Chooser({ year, existing, onSaved }: { year: number; existing: LifeReplay | null; onSaved: (r: LifeReplay) => void }) {
  const cand = useQuery({ queryKey: ["advanced", "replay-candidates", year], queryFn: () => api.replay.candidates(year) });
  const [title, setTitle] = useState(existing?.title ?? `My ${year}`);
  const [intro, setIntro] = useState(existing?.intro ?? "");
  const [entries, setEntries] = useState<Set<string>>(new Set(existing?.entries.map((e) => e.id) ?? []));
  const [mems, setMems] = useState<Set<string>>(new Set(existing?.memories.map((m) => m.id) ?? []));
  const save = useMutation({ mutationFn: () => api.replay.save(year, { title, intro, entry_ids: [...entries], memory_ids: [...mems], version: existing?.version }),
    onSuccess: onSaved });
  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); setter(n); };
  const c = cand.data;
  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="card grid gap-4 p-5 sm:grid-cols-2">
        <div><label htmlFor="rp-title" className="label">Title</label><input id="rp-title" className="input" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
        <div className="sm:col-span-2"><label htmlFor="rp-intro" className="label">A few words to open with (optional)</label>
          <textarea id="rp-intro" className="input" rows={2} maxLength={2000} value={intro} onChange={(e) => setIntro(e.target.value)} /></div>
      </div>
      <FormError message={errorMessage(cand.error)} />
      {c && (
        <>
          <section aria-labelledby="ce-h" className="space-y-2">
            <h2 id="ce-h" className="font-display text-2xl text-deep-burgundy">Diary entries from {year}</h2>
            <p className="text-sm text-muted-rose">Suggestions first (favourites, photos, travel, gratitude). Nothing is included unless you tick it.
              {c.vault_entries_not_shown ? ` ${c.vault_entries_not_shown} Vault entr${c.vault_entries_not_shown === 1 ? "y isn't" : "ies aren't"} shown — they're encrypted and never used here.` : ""}
              {c.sealed_letters_not_shown ? ` ${c.sealed_letters_not_shown} unopened letter${c.sealed_letters_not_shown === 1 ? "" : "s"} stay sealed.` : ""}</p>
            {c.entries.length === 0 && <p className="text-charcoal/75">No diary entries from {year}.</p>}
            <ul className="max-h-[28rem] space-y-1 overflow-auto rounded-xl border border-muted-rose/15 bg-white p-2">
              {c.entries.map((e) => (
                <li key={e.id}><label className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-soft-blush/40">
                  <input type="checkbox" className="mt-1" checked={entries.has(e.id)} onChange={() => toggle(entries, setEntries, e.id)} />
                  <span className="min-w-0"><span className="font-medium text-deep-burgundy">{e.title || fmt(e.date)}</span>
                    {e.reasons.length > 0 && <span className="ml-2 text-xs text-metallic-crimson">{e.reasons.join(" · ")}</span>}
                    <span className="block truncate text-sm text-charcoal/75">{fmt(e.date)} — {e.snippet}</span></span>
                </label></li>
              ))}
            </ul>
          </section>
          {c.memories.length > 0 && (
            <section aria-labelledby="cm-h" className="space-y-2">
              <h2 id="cm-h" className="font-display text-2xl text-deep-burgundy">Memories</h2>
              <ul className="space-y-1">{c.memories.map((m) => (
                <li key={m.id}><label className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-soft-blush/40">
                  <input type="checkbox" className="mt-1" checked={mems.has(m.id)} onChange={() => toggle(mems, setMems, m.id)} />
                  <span><span className="font-medium text-deep-burgundy">{m.title}</span>{m.contact_name && <span className="text-sm text-muted-rose"> · {m.contact_name}</span>}</span>
                </label></li>
              ))}</ul>
            </section>
          )}
        </>
      )}
      <FormError message={errorMessage(save.error)} />
      <button type="submit" className="btn-primary" disabled={save.isPending || !title.trim()}>Save ({entries.size} entries, {mems.size} memories)</button>
    </form>
  );
}

export default function ReplayPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const ent = useEntitlements();
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [editing, setEditing] = useState(false);
  const [view, setView] = useState<View>("recap");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const replay = useQuery({ queryKey: queryKeys.replay(year), queryFn: () => api.replay.get(year), retry: false });
  useEffect(() => { setEditing(false); }, [year]);
  const story = useMutation({ mutationFn: () => api.replay.narrative(year), onSuccess: (r) => qc.setQueryData(queryKeys.replay(year), r.replay) });
  const book = useMutation({ mutationFn: () => api.replay.toBook(year), onSuccess: (b) => { void invalidateAdvanced(qc); router.push(`/app/journal/books/${b.id}`); } });
  const remove = useMutation({ mutationFn: () => api.replay.remove(year), onSuccess: () => { setConfirmDelete(false); void qc.removeQueries({ queryKey: queryKeys.replay(year) }); void replay.refetch(); } });
  const r = replay.data;
  const missing = (replay.error as { status?: number } | null)?.status === 404;
  const onPlan = ent.data?.features.life_replay;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 print:hidden">
        <div>
          <Link href="/app/journal" className="text-sm text-metallic-crimson hover:underline">← Journal</Link>
          <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Life Replay</h1>
          <p className="mt-1 max-w-xl text-charcoal/75">Your year, from the entries and memories you choose.</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="yr" className="text-sm text-muted-rose">Year</label>
          <select id="yr" className="input-sm" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: 8 }, (_, i) => thisYear - i).map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
      </div>
      {ent.data && !onPlan ? (
        <div className="card p-8 text-center"><p className="font-display text-2xl text-deep-burgundy">Life Replay is part of LLUVIA Plus</p>
          <Link href="/app/settings/billing" className="btn-secondary mt-6">See plans</Link></div>
      ) : editing || missing ? (
        <Chooser year={year} existing={r ?? null} onSaved={(x) => { qc.setQueryData(queryKeys.replay(year), x); setEditing(false); void replay.refetch(); }} />
      ) : !r ? <div className="h-40 animate-pulse rounded-xl bg-soft-blush/50" /> : (
        <>
          <div className="flex flex-wrap gap-2 print:hidden">
            <div role="tablist" aria-label="View" className="flex gap-1">
              {(["recap", "timeline", "scrapbook"] as View[]).map((v) => (
                <button key={v} role="tab" type="button" aria-selected={view === v} onClick={() => setView(v)}
                  className={view === v ? "chip-strong !px-3.5 !py-1.5 !text-sm" : "chip-muted !px-3.5 !py-1.5 !text-sm"}>
                  {v === "recap" ? "Recap" : v === "timeline" ? "Timeline" : "Photo scrapbook"}</button>
              ))}
            </div>
            <span className="flex-1" />
            <button type="button" className="btn-ghost text-sm" onClick={() => setEditing(true)}>Change what&apos;s in it</button>
            <button type="button" className="btn-ghost text-sm" onClick={() => window.print()}>Print or save as PDF</button>
            <button type="button" className="btn-ghost text-sm" disabled={book.isPending} onClick={() => book.mutate()}>Make a memory book</button>
            <button type="button" className="btn-ghost text-sm text-[#A30E19]" onClick={() => setConfirmDelete(true)}>Delete</button>
          </div>
          <FormError message={errorMessage(story.error ?? book.error ?? remove.error)} />
          <article className="card space-y-6 p-8 print:border-0 print:shadow-none">
            <header className="text-center">
              <p className="eyebrow">{r.year}</p>
              <h2 className="mt-2 font-display text-5xl text-deep-burgundy">{r.title}</h2>
              {r.intro && <p className="mx-auto mt-4 max-w-xl whitespace-pre-line text-charcoal/80">{r.intro}</p>}
              {r.unavailable > 0 && <p className="mt-2 text-xs text-muted-rose print:hidden">{r.unavailable} chosen item{r.unavailable === 1 ? " is" : "s are"} no longer available and left out.</p>}
            </header>
            {view === "recap" && (
              <>
                {r.narrative ? (
                  <section className="space-y-2">
                    <p className="text-xs text-muted-rose">{r.narrative_provider === "dev" ? "Development assistant (not AI) — a fixed summary." : "Written by AI from what you allowed it to read."}</p>
                    <p className="whitespace-pre-line border-l-2 border-metallic-rose-gold/60 pl-4 text-lg leading-relaxed">{r.narrative}</p>
                  </section>
                ) : (
                  <div className="space-y-1 print:hidden">
                    <button type="button" className="btn-secondary !px-4 !py-2 text-sm" disabled={story.isPending} onClick={() => story.mutate()}>{story.isPending ? "Writing…" : "Write a year-in-review story"}</button>
                    <p className="text-xs text-muted-rose">Optional. Reads only chosen entries marked “AI may read this entry” (Journal AI must be on) and memories AI may use. Uses 1 AI assistance.</p>
                  </div>
                )}
                {story.data && <><DevNotice notice={story.data.notice} /><p className="text-xs text-muted-rose">Used {story.data.used_entries} entries and {story.data.used_memories} memories; {story.data.skipped_entries} chosen entries weren&apos;t allowed for AI.</p></>}
                <section className="grid gap-4 sm:grid-cols-2">
                  {r.entries.map((e) => (
                    <div key={e.id} className="rounded-xl bg-soft-blush/40 p-4">
                      <p className="text-xs text-muted-rose">{fmt(e.date)}</p>
                      <p className="font-medium text-deep-burgundy">{e.title || "Diary entry"}</p>
                      <p className="mt-1 line-clamp-4 text-sm text-charcoal/85">{e.text}</p>
                    </div>
                  ))}
                </section>
                {r.memories.length > 0 && (
                  <section><h3 className="font-display text-2xl text-deep-burgundy">Memories</h3>
                    <ul className="mt-2 space-y-2">{r.memories.map((m) => <li key={m.id}><span className="font-medium">{m.title}</span>{m.contact_name ? <span className="text-sm text-muted-rose"> · {m.contact_name}</span> : null}{m.body && <p className="text-sm text-charcoal/80">{m.body}</p>}</li>)}</ul></section>
                )}
              </>
            )}
            {view === "timeline" && (
              <ol className="space-y-6 border-l-2 border-metallic-rose-gold/60 pl-6">
                {r.entries.map((e) => (
                  <li key={e.id} className="relative">
                    <span aria-hidden="true" className="absolute -left-[31px] top-1.5 h-3 w-3 rounded-full bg-metallic-crimson" />
                    <p className="text-sm text-muted-rose">{fmt(e.date)}</p>
                    <p className="font-medium text-deep-burgundy">{e.title || "Diary entry"}</p>
                    <p className="whitespace-pre-line text-sm text-charcoal/85">{e.text}</p>
                  </li>
                ))}
              </ol>
            )}
            {view === "scrapbook" && (
              r.entries.some((e) => e.photos.length) ? (
                <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                  {r.entries.flatMap((e) => e.photos.map((url, i) => (
                    <li key={`${e.id}-${i}`} className="rounded-sm bg-white p-2 pb-3 shadow-md" style={{ transform: `rotate(${((i % 3) - 1) * 2}deg)` }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt={`Photo from ${e.title || fmt(e.date)}`} className="aspect-square w-full object-cover" loading="lazy" />
                      <p className="mt-2 text-xs text-charcoal/80">{fmt(e.date)}</p>
                    </li>
                  )))}
                </ul>
              ) : <p className="text-charcoal/75">None of the chosen entries have photos.</p>
            )}
          </article>
        </>
      )}
      <ConfirmDialog open={confirmDelete} danger title={`Delete your ${year} Life Replay?`} busy={remove.isPending} confirmLabel="Delete"
        body="Only the Replay is deleted. Your diary entries and memories aren't touched." onConfirm={() => remove.mutate()} onCancel={() => setConfirmDelete(false)} />
    </div>
  );
}
