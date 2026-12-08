"use client";

/**
 * Emotional calendar (spec §14): what you recorded, by day, week, month or year. Descriptive only —
 * LLUVIA doesn't score, interpret or diagnose moods, and they never influence recommendations.
 */
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { MoodKind } from "@lluvia/contracts";
import { MoodPicker } from "@/components/journal/MoodPicker";
import { api } from "@/lib/api";
import { isoDate, parseIso } from "@/lib/circle";
import { MOODS, journalError, moodInfo, newId } from "@/lib/journal";
import { journalSync } from "@/lib/journalSync";
import { invalidateJournal, useMoodOverview, useMoods } from "@/lib/queries";

type Period = "week" | "month" | "year";

function range(period: Period, anchor: Date): [Date, Date] {
  if (period === "week") {
    const s = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - ((anchor.getDay() + 6) % 7));
    return [s, new Date(s.getFullYear(), s.getMonth(), s.getDate() + 6)];
  }
  if (period === "month") return [new Date(anchor.getFullYear(), anchor.getMonth(), 1), new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0)];
  return [new Date(anchor.getFullYear(), 0, 1), new Date(anchor.getFullYear(), 11, 31)];
}

function shift(period: Period, anchor: Date, n: number): Date {
  if (period === "week") return new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 7 * n);
  if (period === "month") return new Date(anchor.getFullYear(), anchor.getMonth() + n, 1);
  return new Date(anchor.getFullYear() + n, 0, 1);
}

export default function MoodsPage() {
  const qc = useQueryClient();
  const [period, setPeriod] = useState<Period>("month");
  const [anchor, setAnchor] = useState<Date | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => setAnchor(new Date()), []);
  const [start, end] = anchor ? range(period, anchor) : [new Date(0), new Date(0)];
  const s = isoDate(start), e = isoDate(end);
  const overview = useMoodOverview(s, e);
  const moods = useMoods(s, e);
  const byDay = useMemo(() => new Map((overview.data?.days ?? []).map((d) => [d.date, d.moods])), [overview.data]);

  if (!anchor) return null;
  const title = period === "year" ? String(start.getFullYear())
    : period === "month" ? start.toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : `${start.toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${end.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
  const total = overview.data?.total ?? 0;
  const max = Math.max(1, ...Object.values(overview.data?.counts ?? {}).map((n) => n ?? 0));

  const days: Date[] = [];
  if (period !== "year") {
    const gridStart = period === "week" ? start : new Date(start.getFullYear(), start.getMonth(), 1 - ((start.getDay() + 6) % 7));
    const count = period === "week" ? 7 : 42;
    for (let i = 0; i < count; i++) days.push(new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i));
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <Link href="/app/journal" className="text-sm text-metallic-crimson hover:underline">← My Journal</Link>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Moods</h1>
        <p className="mt-1 text-sm text-muted-rose">
          Only what you record. LLUVIA doesn&apos;t analyse or diagnose your moods, and they never affect suggestions.
        </p>
      </div>

      <section aria-labelledby="record-h" className="card p-6">
        <h2 id="record-h" className="sr-only">Record a mood</h2>
        <MoodPicker idPrefix="moodpage" onSave={async (c) => {
          await journalSync().recordMood({ id: newId(), ...c, recorded_at: new Date().toISOString(), local_date: isoDate(new Date()) });
          await journalSync().flush();
          void invalidateJournal(qc);
          setSaved(`Saved: ${c.custom_label ?? moodInfo(c.mood).label}.`);
        }} />
        <p role="status" className="mt-2 text-sm text-muted-rose">{saved}</p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Period" className="flex rounded-full border border-muted-rose/20 bg-white p-1">
          {(["week", "month", "year"] as Period[]).map((p) => (
            <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}
              className={`rounded-full px-4 py-1.5 text-sm capitalize ${period === p ? "bg-metallic-crimson text-white" : "text-deep-burgundy"}`}>{p}</button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-ghost" aria-label={`Previous ${period}`} onClick={() => setAnchor(shift(period, anchor, -1))}>‹</button>
          <h2 className="min-w-[180px] text-center font-medium text-deep-burgundy" aria-live="polite">{title}</h2>
          <button type="button" className="btn-ghost" aria-label={`Next ${period}`} onClick={() => setAnchor(shift(period, anchor, 1))}>›</button>
        </div>
      </div>

      {overview.isError && <p role="alert" className="card p-4 text-[#A30E19]">{journalError(overview.error)}</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section aria-label="Mood calendar" className="card p-5">
          {period === "year" ? (
            <div className="grid grid-cols-3 gap-4 sm:grid-cols-4">
              {Array.from({ length: 12 }, (_, m) => {
                const monthDays = new Date(start.getFullYear(), m + 1, 0).getDate();
                const counts = new Map<MoodKind, number>();
                for (let d = 1; d <= monthDays; d++) {
                  for (const mood of byDay.get(isoDate(new Date(start.getFullYear(), m, d))) ?? []) counts.set(mood, (counts.get(mood) ?? 0) + 1);
                }
                const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
                return (
                  <div key={m} className="rounded-lg bg-soft-blush/40 p-3">
                    <p className="text-sm font-medium text-deep-burgundy">{new Date(2000, m, 1).toLocaleDateString(undefined, { month: "short" })}</p>
                    <p className="mt-1 text-lg" aria-label={top.length ? top.map(([k, n]) => `${moodInfo(k).label} ${n}`).join(", ") : "No moods"}>
                      {top.length ? top.map(([k]) => moodInfo(k).emoji).join(" ") : <span className="text-sm text-muted-rose">—</span>}
                    </p>
                  </div>
                );
              })}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-7 text-center text-xs font-semibold text-muted-rose" aria-hidden>
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d}>{d}</span>)}
              </div>
              <div className="mt-2 grid grid-cols-7 gap-1.5">
                {days.map((d) => {
                  const key = isoDate(d);
                  const list = byDay.get(key) ?? [];
                  const outside = period === "month" && d.getMonth() !== start.getMonth();
                  const last = list[list.length - 1];
                  return (
                    <div key={key} className={`flex min-h-16 flex-col items-center rounded-lg p-1.5 ${outside ? "opacity-30" : ""}`}
                      style={{ background: last ? `${moodInfo(last).colour}26` : "rgba(255,229,236,0.35)" }}
                      aria-label={`${d.toLocaleDateString(undefined, { day: "numeric", month: "long" })}: ${list.length ? list.map((m) => moodInfo(m).label).join(", ") : "no mood recorded"}`}
                      role="group">
                      <span className="text-xs text-deep-burgundy">{d.getDate()}</span>
                      <span className="text-base leading-tight" aria-hidden>{list.slice(-2).map((m) => moodInfo(m).emoji).join("")}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>

        <section aria-labelledby="summary-h" className="card p-5">
          <h2 id="summary-h" className="font-medium text-deep-burgundy">{total} {total === 1 ? "mood" : "moods"} recorded</h2>
          {total === 0 ? (
            <p className="mt-2 text-sm text-muted-rose">Nothing recorded in this {period}.</p>
          ) : (
            <table className="mt-3 w-full text-sm">
              <caption className="sr-only">How often each mood was recorded</caption>
              <thead className="sr-only"><tr><th>Mood</th><th>Times</th><th>Average intensity</th></tr></thead>
              <tbody>
                {MOODS.filter((m) => overview.data?.counts[m.value]).map((m) => {
                  const n = overview.data!.counts[m.value]!;
                  const avg = overview.data!.average_intensity[m.value];
                  return (
                    <tr key={m.value}>
                      <th scope="row" className="py-1.5 pr-2 text-left font-normal">{m.emoji} {m.label}</th>
                      <td className="w-full py-1.5">
                        <div className="flex items-center gap-2">
                          <div className="h-2 rounded-full" style={{ width: `${(n / max) * 100}%`, background: m.colour, minWidth: 6 }} aria-hidden />
                          <span>{n}</span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-1.5 pl-2 text-xs text-muted-rose">{avg ? `avg ${avg}/5` : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {period !== "year" && (moods.data?.length ?? 0) > 0 && (
        <section aria-labelledby="notes-h" className="card p-5">
          <h2 id="notes-h" className="font-medium text-deep-burgundy">Notes</h2>
          <ul className="mt-2 divide-y divide-muted-rose/10">
            {moods.data!.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                <span>
                  {moodInfo(m.mood).emoji} <strong className="font-medium text-deep-burgundy">{m.custom_label ?? moodInfo(m.mood).label}</strong>
                  {m.intensity ? ` · ${m.intensity}/5` : ""}{m.note ? ` — ${m.note}` : ""}
                  <span className="block text-xs text-muted-rose">
                    {parseIso(m.local_date).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}
                    {m.entry_id && <> · <Link href={`/app/journal?entry=${m.entry_id}`} className="underline">entry</Link></>}
                  </span>
                </span>
                <button type="button" className="text-xs font-medium text-[#A30E19] hover:underline" onClick={async () => {
                  try { await api.moods.remove(m.id); void invalidateJournal(qc); }
                  catch (err) { setSaved(journalError(err)); }
                }} aria-label={`Delete ${m.custom_label ?? moodInfo(m.mood).label} mood`}>Delete</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
