"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { CalendarItem, OccasionKind } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { OccasionEditor } from "@/components/circle/OccasionEditor";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { KIND_LABELS, errorMessage, isoDate, monthName, parseIso } from "@/lib/circle";
import { useCalendar, useContacts } from "@/lib/queries";

type View = "month" | "week" | "agenda";
const VIEW_KEY = "lluvia.calendar.view";
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfWeek = (d: Date) => addDays(d, -((d.getDay() + 6) % 7)); // Monday
const sameDay = (a: Date, b: Date) => isoDate(a) === isoDate(b);

const KIND_STYLE: Record<OccasionKind, string> = {
  birthday: "bg-[#FBD5DE] text-[#8D1236]",
  anniversary: "bg-[#F3E3DA] text-[#6B3A2E]",
  custom: "bg-[#EDE7F6] text-[#4A3A6B]",
};

function range(view: View, cursor: Date): { start: Date; end: Date } {
  if (view === "week") {
    const s = startOfWeek(cursor);
    return { start: s, end: addDays(s, 6) };
  }
  if (view === "agenda") return { start: cursor, end: addDays(cursor, 89) };
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const s = startOfWeek(first);
  return { start: s, end: addDays(s, 41) };
}

function Item({ item, compact }: { item: CalendarItem; compact?: boolean }) {
  const label = item.years !== null && item.kind !== "custom"
    ? `${item.title} (${item.kind === "birthday" ? `turns ${item.years}` : `${item.years} years`})`
    : item.title;
  const body = (
    <span className={`block truncate rounded px-1.5 py-0.5 text-xs font-medium ${KIND_STYLE[item.kind]}`} title={label}>
      {compact ? item.contact_name ?? item.title : label}
    </span>
  );
  return item.contact_id ? <Link href={`/app/circle/${item.contact_id}`} className="block hover:opacity-80">{body}</Link> : body;
}

export default function CalendarPage() {
  // Dates depend on the viewer's clock, time zone and locale, so the calendar renders in the browser only.
  const [today, setToday] = useState<Date | null>(null);
  useEffect(() => {
    const n = new Date();
    setToday(new Date(n.getFullYear(), n.getMonth(), n.getDate()));
  }, []);
  if (!today) return <div className="mx-auto h-96 max-w-[1400px] animate-pulse rounded-xl bg-soft-blush/50" />;
  return <CalendarView today={today} />;
}

function CalendarView({ today }: { today: Date }) {
  const [view, setView] = useState<View>("month");
  const [cursor, setCursor] = useState(today);
  const [kind, setKind] = useState<OccasionKind | "">("");
  const [contactId, setContactId] = useState("");
  const [selectedDay, setSelectedDay] = useState<Date>(today);
  const [adding, setAdding] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY) as View | null;
      if (v === "month" || v === "week" || v === "agenda") setView(v);
      else if (window.matchMedia("(max-width: 767px)").matches) setView("agenda");
    } catch {}
  }, []);
  const chooseView = (v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
  };

  const { start, end } = range(view, cursor);
  const cal = useCalendar({ start: isoDate(start), end: isoDate(end), kind: kind || undefined, contact_id: contactId || undefined });
  const people = useContacts({ sort: "name", limit: 200 });

  const byDay = useMemo(() => {
    const m = new Map<string, CalendarItem[]>();
    for (const it of cal.data?.items ?? []) m.set(it.date, [...(m.get(it.date) ?? []), it]);
    return m;
  }, [cal.data]);

  const step = (dir: 1 | -1) => {
    if (view === "month") setCursor((c) => new Date(c.getFullYear(), c.getMonth() + dir, 1));
    else if (view === "week") setCursor((c) => addDays(c, 7 * dir));
    else setCursor((c) => addDays(c, 90 * dir));
  };

  const title = view === "month"
    ? `${monthName(cursor.getMonth() + 1)} ${cursor.getFullYear()}`
    : `${start.toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ${end.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;

  const download = async () => {
    setExportError(null);
    setExporting(true);
    try {
      const text = await api.calendar.exportIcs();
      const url = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "lluvia-occasions.ics";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setExportError(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const days = Array.from({ length: Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1 }, (_, i) => addDays(start, i));
  const selectedItems = byDay.get(isoDate(selectedDay)) ?? [];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">LLUVIA Calendar</p>
          <h1 className="mt-1 font-display text-4xl text-deep-burgundy">Calendar</h1>
          <p className="mt-1 text-charcoal/70">Every birthday, anniversary and special day in one place.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost border border-muted-rose/20 bg-white/60" onClick={download} disabled={exporting}>
            <Icons.download className="h-4 w-4" />{exporting ? "Preparing…" : "Download .ics"}
          </button>
          <button type="button" className="btn-primary px-5 py-2.5 text-sm" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
            <Icons.plus className="h-4 w-4" />Add occasion
          </button>
        </div>
      </header>
      <FormError message={exportError} />
      <p className="text-xs text-muted-rose">
        The .ics file contains occasion titles and dates only, for importing into another calendar app. Syncing with Google Calendar isn&apos;t available yet.
      </p>

      {adding && (
        <div className="max-w-2xl">
          <OccasionEditor contactId={null} people={(people.data?.items ?? []).map((c) => ({ id: c.id, display_name: c.display_name }))}
            onDone={() => setAdding(false)} />
        </div>
      )}

      <div className="card flex flex-wrap items-center gap-2 p-3">
        <div className="flex items-center gap-1">
          <button type="button" className="btn-ghost px-2" aria-label="Previous" onClick={() => step(-1)}><Icons.collapse className="h-4 w-4" /></button>
          <button type="button" className="btn-ghost px-3" onClick={() => { setCursor(today); setSelectedDay(today); }}>Today</button>
          <button type="button" className="btn-ghost px-2" aria-label="Next" onClick={() => step(1)}><Icons.expand className="h-4 w-4" /></button>
        </div>
        <h2 className="min-w-[180px] font-display text-2xl text-deep-burgundy" aria-live="polite">{title}</h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label htmlFor="cal-kind" className="sr-only">Occasion type</label>
          <select id="cal-kind" className="input-sm" value={kind} onChange={(e) => setKind(e.target.value as OccasionKind | "")}>
            <option value="">All occasions</option>
            <option value="birthday">Birthdays</option>
            <option value="anniversary">Anniversaries</option>
            <option value="custom">Other occasions</option>
          </select>
          <label htmlFor="cal-person" className="sr-only">Person</label>
          <select id="cal-person" className="input-sm max-w-[180px]" value={contactId} onChange={(e) => setContactId(e.target.value)}>
            <option value="">Everyone</option>
            {(people.data?.items ?? []).map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
          </select>
          <div className="flex rounded-full border border-muted-rose/20 p-0.5" role="group" aria-label="Calendar view">
            {(["month", "week", "agenda"] as View[]).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => chooseView(v)}
                className={`rounded-full px-3 py-1 text-sm capitalize ${view === v ? "bg-soft-blush font-medium text-deep-burgundy" : "text-muted-rose"}`}>
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {cal.isError ? (
        <div className="card p-8 text-center">
          <p className="text-charcoal/80">{errorMessage(cal.error)}</p>
          <button type="button" className="btn-secondary mt-4" onClick={() => cal.refetch()}>Try again</button>
        </div>
      ) : view === "agenda" ? (
        <section aria-label="Agenda" className="card p-6">
          {cal.isLoading ? <div className="h-40 animate-pulse rounded bg-soft-blush/50" /> : (cal.data?.items.length ?? 0) === 0 ? (
            <p className="py-6 text-center text-charcoal/70">Nothing in these 90 days. <Link href="/app/circle" className="text-metallic-crimson underline">Add people and their special days</Link>.</p>
          ) : (
            <ol className="divide-y divide-muted-rose/10">
              {[...byDay.entries()].map(([date, items]) => {
                const d = parseIso(date);
                return (
                  <li key={date} className="flex gap-5 py-3.5">
                    <div className={`w-16 flex-none text-center ${sameDay(d, today) ? "text-metallic-crimson" : "text-deep-burgundy"}`}>
                      <p className="text-xs uppercase tracking-wide text-muted-rose">{d.toLocaleDateString(undefined, { weekday: "short" })}</p>
                      <p className="font-display text-2xl">{d.getDate()}</p>
                      <p className="text-xs text-muted-rose">{d.toLocaleDateString(undefined, { month: "short" })}</p>
                    </div>
                    <ul className="min-w-0 flex-1 space-y-1.5 self-center">
                      {items.map((it) => <li key={it.occasion_id}><Item item={it} /></li>)}
                    </ul>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
          <section aria-label={view === "month" ? "Month" : "Week"} className="card overflow-hidden">
            <div className="grid grid-cols-7 border-b border-muted-rose/10 text-center text-xs font-semibold uppercase tracking-wide text-muted-rose">
              {WEEKDAYS.map((w) => <div key={w} className="py-2" aria-hidden="true">{w}</div>)}
            </div>
            <ul className="grid grid-cols-7">
              {days.map((d) => {
                const items = byDay.get(isoDate(d)) ?? [];
                const outside = view === "month" && d.getMonth() !== cursor.getMonth();
                const isToday = sameDay(d, today);
                const isSel = sameDay(d, selectedDay);
                const label = `${d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}${items.length ? `, ${items.length} ${items.length === 1 ? "occasion" : "occasions"}` : ""}`;
                return (
                  <li key={isoDate(d)} className={`border-b border-r border-muted-rose/10 ${view === "week" ? "min-h-[180px]" : "min-h-[64px] md:min-h-[112px]"} ${outside ? "bg-metallic-pearl/40" : "bg-white/50"} ${isSel ? "ring-2 ring-inset ring-metallic-crimson/40" : ""}`}>
                    <button type="button" aria-label={label} aria-pressed={isSel} onClick={() => setSelectedDay(d)}
                      className="flex w-full items-center justify-between px-2 pt-1.5 text-left">
                      <span className={`flex h-7 w-7 items-center justify-center rounded-full text-sm ${isToday ? "bg-metallic-crimson font-semibold text-white" : outside ? "text-muted-rose/60" : "text-deep-burgundy"}`}>
                        {d.getDate()}
                      </span>
                      {items.length > 0 && <span className="h-1.5 w-1.5 rounded-full bg-metallic-crimson md:hidden" aria-hidden="true" />}
                    </button>
                    <ul className="hidden space-y-1 px-1.5 pb-1.5 pt-1 md:block">
                      {items.slice(0, view === "week" ? 8 : 3).map((it) => <li key={it.occasion_id}><Item item={it} compact={view === "month"} /></li>)}
                      {items.length > (view === "week" ? 8 : 3) && (
                        <li><button type="button" className="px-1 text-xs text-metallic-crimson" onClick={() => setSelectedDay(d)}>+{items.length - (view === "week" ? 8 : 3)} more</button></li>
                      )}
                    </ul>
                  </li>
                );
              })}
            </ul>
            {cal.isFetching && <p className="sr-only" role="status">Loading occasions…</p>}
          </section>
          <aside aria-labelledby="day-title" className="card h-fit p-5">
            <h2 id="day-title" className="font-display text-xl text-deep-burgundy">
              {selectedDay.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
            </h2>
            {selectedItems.length === 0 ? (
              <p className="mt-2 text-sm text-muted-rose">Nothing on this day.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {selectedItems.map((it) => (
                  <li key={it.occasion_id}>
                    <Item item={it} />
                    <p className="mt-0.5 px-1.5 text-xs text-muted-rose">{KIND_LABELS[it.kind]}{it.contact_name ? ` · ${it.contact_name}` : ""}</p>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
