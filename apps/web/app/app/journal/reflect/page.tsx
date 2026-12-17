"use client";

/**
 * Journal AI over a period (spec §15): summaries and reflections from entries you allowed AI to read,
 * saved reflections, and search by meaning. Vault entries and sealed letters are never included here.
 */
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { JournalAITask, JournalAssist, JournalSearch } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { AssistResult } from "@/components/journal/EntryAI";
import { AIUsageMeter } from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { errorMessage, isoDate } from "@/lib/circle";
import { invalidateIntelligence, useIntelligenceStatus, usePreferences, useReflections } from "@/lib/queries";

const TASKS: { task: JournalAITask; label: string }[] = [
  { task: "reflection", label: "Reflection" },
  { task: "summary", label: "Summary" },
  { task: "gratitude", label: "Gratitude" },
  { task: "achievements", label: "Achievements" },
  { task: "themes", label: "Themes" },
];
const KIND_LABEL: Record<string, string> = Object.fromEntries(TASKS.map((t) => [t.task, t.label]));

const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return isoDate(d); };

export default function ReflectPage() {
  const qc = useQueryClient();
  const status = useIntelligenceStatus();
  const prefs = usePreferences();
  const ready = Boolean(status.data?.journal_ai_on_plan && status.data.ai.available && prefs.data?.journal_ai_enabled);
  const reflections = useReflections(Boolean(status.data?.journal_ai_on_plan));
  const [task, setTask] = useState<JournalAITask>("reflection");
  const [start, setStart] = useState(daysAgo(6));
  const [end, setEnd] = useState(isoDate(new Date()));
  const [result, setResult] = useState<JournalAssist | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<JournalSearch | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const run = useMutation({
    mutationFn: () => api.journalAI.assist({ task, start, end }),
    onSuccess: (r) => { setResult(r); void invalidateIntelligence(qc); },
  });
  const search = useMutation({ mutationFn: () => api.journalAI.search(q.trim()), onSuccess: setHits });
  const remove = useMutation({
    mutationFn: (id: string) => api.journalAI.removeReflection(id),
    onSuccess: () => { setDeleting(null); void invalidateIntelligence(qc); },
  });

  const s = status.data;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/app/journal" className="text-sm text-metallic-crimson hover:underline">← Journal</Link>
          <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Reflect</h1>
          <p className="mt-2 max-w-xl text-charcoal/75">
            Look back over a stretch of time. AI reads only entries you marked “AI may read this entry” — never Vault
            entries or sealed letters.
          </p>
        </div>
        {s && ready && <AIUsageMeter usage={s.assist_usage} label="AI assistance this month" />}
      </header>

      {!s ? <div className="h-40 animate-pulse rounded-xl bg-soft-blush/50" /> : !s.journal_ai_on_plan ? (
        <p className="card p-6 text-charcoal/80">Journal AI is part of <Link href="/app/settings#plan" className="underline">LLUVIA Plus</Link>.</p>
      ) : !s.ai.available ? (
        <p className="card p-6 text-charcoal/80">AI isn&apos;t set up on this server yet.</p>
      ) : !prefs.data?.journal_ai_enabled ? (
        <p className="card p-6 text-charcoal/80">Journal AI is off. Turn it on in <Link href="/app/settings#intelligence" className="underline">Settings</Link> first.</p>
      ) : (
        <>
          <form className="card space-y-4 p-6" onSubmit={(e) => { e.preventDefault(); run.mutate(); }}>
            <h2 className="font-display text-2xl text-deep-burgundy">Look back</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="r-task" className="label">What</label>
                <select id="r-task" className="input" value={task} onChange={(e) => setTask(e.target.value as JournalAITask)}>
                  {TASKS.map((t) => <option key={t.task} value={t.task}>{t.label}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="r-start" className="label">From</label>
                <input id="r-start" type="date" className="input" value={start} max={end} onChange={(e) => setStart(e.target.value)} />
              </div>
              <div>
                <label htmlFor="r-end" className="label">To</label>
                <input id="r-end" type="date" className="input" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {[["Last 7 days", 6], ["Last 30 days", 29], ["Last year", 364]].map(([label, n]) => (
                <button key={label} type="button" className="chip" onClick={() => { setStart(daysAgo(n as number)); setEnd(isoDate(new Date())); }}>{label}</button>
              ))}
            </div>
            <FormError message={errorMessage(run.error)} />
            <button type="submit" className="btn-primary" disabled={run.isPending || !start || !end}>{run.isPending ? "Reading…" : "Look back"}</button>
            {result && <AssistResult result={result} title={`${KIND_LABEL[result.task] ?? "Reflection"}: ${start} to ${end}`} />}
          </form>

          <section className="card space-y-3 p-6" aria-labelledby="search-h">
            <h2 id="search-h" className="font-display text-2xl text-deep-burgundy">Search by meaning</h2>
            {s.search.simulated && (
              <p className="text-sm text-muted-rose">Development mode: this matches shared words, not meaning.</p>
            )}
            {!s.search.available ? <p className="text-sm text-muted-rose">Search by meaning isn&apos;t set up on this server yet.</p> : (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim()) search.mutate(); }}>
                <label htmlFor="r-q" className="sr-only">Search your diary by meaning</label>
                <input id="r-q" type="search" className="input flex-1" value={q} onChange={(e) => setQ(e.target.value)}
                  placeholder="e.g. times I felt proud" />
                <button type="submit" className="btn-secondary" disabled={!q.trim() || search.isPending}>Search</button>
              </form>
            )}
            <FormError message={errorMessage(search.error)} />
            {hits && (
              <div aria-live="polite">
                <p className="text-xs text-muted-rose">Searched {hits.searched} {hits.searched === 1 ? "entry" : "entries"} you allowed AI to read.</p>
                {hits.items.length === 0 ? <p className="mt-2 text-sm text-charcoal/80">Nothing matched.</p> : (
                  <ul className="mt-2 divide-y divide-muted-rose/10">
                    {hits.items.map((h) => (
                      <li key={h.id} className="py-2.5">
                        <Link href={`/app/journal?entry=${h.id}`} className="font-medium text-deep-burgundy hover:underline">
                          {h.title || new Date(`${h.date}T00:00`).toLocaleDateString()}
                        </Link>
                        <p className="text-sm text-charcoal/80">{h.snippet}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </>
      )}

      {(reflections.data?.length ?? 0) > 0 && (
        <section className="space-y-3" aria-labelledby="saved-h">
          <h2 id="saved-h" className="font-display text-2xl text-deep-burgundy">Saved reflections</h2>
          <FormError message={errorMessage(remove.error)} />
          <ul className="space-y-3">
            {reflections.data!.map((r) => (
              <li key={r.id} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-medium text-deep-burgundy">{r.title}</h3>
                    <p className="text-xs text-muted-rose">{KIND_LABEL[r.kind] ?? r.kind} · {r.entry_ids.length} {r.entry_ids.length === 1 ? "entry" : "entries"} · saved {new Date(r.created_at).toLocaleDateString()}{r.provider === "dev" ? " · development sample" : ""}</p>
                  </div>
                  <button type="button" className="btn-ghost px-2.5 py-1 text-sm text-[#A30E19]" aria-label={`Delete “${r.title}”`} onClick={() => setDeleting(r.id)}>Delete</button>
                </div>
                {r.recorded.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-charcoal/90">{r.recorded.map((p, i) => <li key={i}>{p.text}</li>)}</ul>
                )}
                {r.reflection && (
                  <p className="mt-2 whitespace-pre-line border-l-2 border-metallic-rose-gold/60 pl-3 text-sm text-charcoal/80">
                    <span className="sr-only">AI reflection: </span>{r.reflection}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <ConfirmDialog open={deleting !== null} title="Delete this reflection?" danger busy={remove.isPending}
        body="Only the saved reflection is deleted. Your entries aren't affected." confirmLabel="Delete"
        onConfirm={() => deleting && remove.mutate(deleting)} onCancel={() => setDeleting(null)} />
    </div>
  );
}
