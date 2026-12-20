"use client";

/**
 * Desktop journal workspace (spec §6.4): entry sidebar with search and filters, the editor, and a side
 * panel with the calendar, On This Day and a reflection prompt. On small screens the list and the
 * editor are shown one at a time.
 */
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { EntryListQuery, EntrySummary, EntryType, MoodKind } from "@lluvia/contracts";
import { Icons } from "@/components/icons";
import { EntryEditor, type NewEntryDefaults } from "@/components/journal/EntryEditor";
import { isoDate, parseIso } from "@/lib/circle";
import { ENTRY_TYPES, LETTER_TYPES, docText, journalError, moodInfo, newId, promptForDay, typeLabel } from "@/lib/journal";
import { journalSync, type LocalFields } from "@/lib/journalSync";
import {
  useEntries, useJournalCalendar, useNotebooks, useOnThisDay, usePreferences, useTags,
} from "@/lib/queries";
import { useVault } from "@/lib/vault";

type Filter = "all" | "favourites" | "pinned" | "photos" | "voice" | "letters" | "vault" | "archived";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All entries" }, { value: "favourites", label: "Favourites" }, { value: "pinned", label: "Pinned" },
  { value: "photos", label: "With photos" }, { value: "voice", label: "With voice notes" },
  { value: "letters", label: "Letters" }, { value: "vault", label: "Private Vault" }, { value: "archived", label: "Archived" },
];

function filterQuery(f: Filter): EntryListQuery {
  switch (f) {
    case "favourites": return { favourite: true };
    case "pinned": return { pinned: true };
    case "photos": return { has: "photo" };
    case "voice": return { has: "audio" };
    case "vault": return { vault: "only" };
    case "archived": return { archived: "only" };
    default: return {};
  }
}

interface ListItem { id: string; date: string; title: string; excerpt: string | null; summary?: EntrySummary;
  localOnly?: boolean; locked?: boolean; sealed?: boolean; vault?: boolean; moods: MoodKind[]; photos: number; audio: number }

function useLocalDrafts() {
  const engine = journalSync();
  const snap = useSyncExternalStore(engine.subscribe, engine.getSnapshot, () => 0);
  const [drafts, setDrafts] = useState<{ id: string; fields: LocalFields; baseVersion: number | null }[]>([]);
  useEffect(() => { void engine.localEntries().then((r) => setDrafts(r.filter((x) => !x.deleted))); }, [engine, snap]);
  return drafts;
}

function MiniCalendar({ month, setMonth, selected, onSelect }: {
  month: Date; setMonth: (d: Date) => void; selected: string | null; onSelect: (d: string | null) => void;
}) {
  const start = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = new Date(start.getFullYear(), start.getMonth(), 1 - ((start.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i));
  const cal = useJournalCalendar(isoDate(days[0]), isoDate(days[41]));
  const byDay = new Map((cal.data?.days ?? []).map((d) => [d.date, d]));
  const today = isoDate(new Date());
  return (
    <div className="card p-4">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" className="btn-ghost !px-2" aria-label="Previous month"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button>
        <h2 className="text-sm font-semibold text-deep-burgundy" aria-live="polite">
          {month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </h2>
        <button type="button" className="btn-ghost !px-2" aria-label="Next month"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button>
      </div>
      <div className="grid grid-cols-7 text-center text-[11px] font-semibold text-muted-rose" aria-hidden>
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-y-1">
        {days.map((d) => {
          const key = isoDate(d);
          const info = byDay.get(key);
          const outside = d.getMonth() !== month.getMonth();
          const mood = info?.moods[info.moods.length - 1];
          return (
            <button key={key} type="button" disabled={outside} onClick={() => onSelect(selected === key ? null : key)}
              aria-pressed={selected === key}
              aria-label={`${d.toLocaleDateString(undefined, { day: "numeric", month: "long" })}${info?.entry_count ? `, ${info.entry_count} ${info.entry_count === 1 ? "entry" : "entries"}` : ""}${mood ? `, felt ${moodInfo(mood).label.toLowerCase()}` : ""}`}
              className={`relative mx-auto flex h-8 w-8 flex-col items-center justify-center rounded-full text-xs ${outside ? "opacity-25" : ""} ${
                selected === key ? "ring-2 ring-metallic-crimson" : ""} ${key === today ? "bg-metallic-crimson text-white" : "text-deep-burgundy hover:bg-soft-blush"}`}>
              {d.getDate()}
              {(info?.entry_count || mood) && !outside ? (
                <span aria-hidden className="absolute bottom-0.5 h-1.5 w-1.5 rounded-full"
                  style={{ background: mood ? moodInfo(mood).colour : "#C9184A" }} />
              ) : null}
            </button>
          );
        })}
      </div>
      <Link href="/app/journal/moods" className="mt-3 block text-center text-xs font-medium text-metallic-crimson hover:underline">
        Emotional calendar →
      </Link>
    </div>
  );
}

function OnThisDayCard({ onOpen }: { onOpen: (id: string) => void }) {
  const otd = useOnThisDay();
  const prefs = usePreferences();
  if (!otd.data || !otd.data.enabled || otd.data.items.length === 0) return null;
  return (
    <section aria-labelledby="otd-h" className="card p-4">
      <h2 id="otd-h" className="eyebrow">On this day</h2>
      <ul className="mt-2 space-y-2">
        {otd.data.items.map(({ years_ago, entry }) => (
          <li key={entry.id}>
            <button type="button" className="w-full rounded-lg p-2 text-left hover:bg-soft-blush/60" onClick={() => onOpen(entry.id)}>
              <span className="block text-xs text-muted-rose">{years_ago} {years_ago === 1 ? "year" : "years"} ago</span>
              <span className="block font-medium text-deep-burgundy">{entry.title || typeLabel(entry.entry_type)}</span>
              {!prefs.data?.hide_journal_previews && entry.excerpt && (
                <span className="line-clamp-2 block text-sm text-charcoal/70">{entry.excerpt}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <Link href="/app/settings#journal" className="mt-2 block text-xs text-muted-rose hover:underline">On This Day settings</Link>
    </section>
  );
}

function Workspace() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const vault = useVault();
  const prefs = usePreferences();
  const notebooks = useNotebooks();
  const tags = useTags();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [type, setType] = useState<EntryType | "">("");
  const [tag, setTag] = useState("");
  const [notebook, setNotebook] = useState("");
  const [day, setDay] = useState<string | null>(null);
  const [month, setMonth] = useState<Date | null>(null);
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => { const n = new Date(); setToday(isoDate(n)); setMonth(new Date(n.getFullYear(), n.getMonth(), 1)); }, []);
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 250); return () => clearTimeout(t); }, [search]);

  const selected = params.get("entry");
  const isNew = params.get("new") === "1";
  const defaults: NewEntryDefaults = useMemo(() => ({
    entry_type: (params.get("type") as EntryType) || "daily",
    entry_date: params.get("date") || today || isoDate(new Date()),
    vault: params.get("vault") === "1",
    journal_id: params.get("journal") || null,
  }), [params, today]);

  const query: EntryListQuery = {
    ...filterQuery(filter), q: q || undefined, entry_type: filter === "letters" ? undefined : type || undefined,
    tag: tag || undefined, journal_id: notebook || undefined, from: day ?? undefined, to: day ?? undefined, limit: 100,
  };
  const entries = useEntries(query);
  // The server can't search Vault entries (it only has ciphertext), so while the Vault is unlocked they're
  // fetched without the search words and matched here, on this device.
  const searchVault = Boolean(q) && vault.unlocked && filter !== "archived";
  const vaultEntries = useEntries({ ...query, q: undefined, vault: "only", limit: 100 }, searchVault);
  const drafts = useLocalDrafts();
  const hidePreviews = prefs.data?.hide_journal_previews ?? true;

  const items: ListItem[] = useMemo(() => {
    const out: ListItem[] = [];
    const serverIds = new Set(entries.data?.items.map((e) => e.id));
    // Entries written on this device that haven't reached the server yet.
    for (const d of drafts) {
      if (d.baseVersion !== null || serverIds.has(d.id)) continue;
      const f = d.fields;
      const p = f.is_vault ? vault.decrypt(d.id, f.vault_ciphertext ?? null, f.vault_nonce ?? null) : null;
      const title = f.is_vault ? p?.title ?? (vault.unlocked ? "Untitled" : "Locked entry") : f.title ?? "";
      if (q && !`${title}`.toLowerCase().includes(q.toLowerCase())) continue;
      out.push({ id: d.id, date: f.entry_date, title: title || "Untitled", excerpt: null, localOnly: true,
        vault: !!f.is_vault, locked: !!f.is_vault && !vault.unlocked, moods: [], photos: 0, audio: 0 });
    }
    for (const e of entries.data?.items ?? []) {
      if (filter === "letters" && !LETTER_TYPES.includes(e.entry_type)) continue;
      let title = e.title ?? "", excerpt = e.excerpt;
      if (e.is_vault) {
        const p = vault.decrypt(e.id, e.vault_ciphertext, e.vault_nonce);
        title = p?.title ?? (vault.unlocked ? "" : "Locked entry");
        excerpt = null;
      }
      out.push({ id: e.id, date: e.entry_date, title: e.sealed ? "Sealed letter" : title || typeLabel(e.entry_type),
        excerpt: e.sealed ? `Opens ${e.unlock_at ? new Date(e.unlock_at).toLocaleDateString() : "later"}` : excerpt,
        summary: e, sealed: e.sealed, vault: e.is_vault, locked: e.is_vault && !vault.unlocked, moods: e.moods,
        photos: e.photo_count, audio: e.audio_count });
    }
    if (searchVault) {
      const seen = new Set(out.map((x) => x.id));
      const needle = q.toLowerCase();
      for (const e of vaultEntries.data?.items ?? []) {
        if (seen.has(e.id) || e.sealed) continue;
        const p = vault.decrypt(e.id, e.vault_ciphertext, e.vault_nonce);
        if (!p || !`${p.title ?? ""}
${docText(p.body)}
${p.tags.join(" ")}`.toLowerCase().includes(needle)) continue;
        out.push({ id: e.id, date: e.entry_date, title: p.title || typeLabel(e.entry_type), excerpt: null, summary: e,
          vault: true, locked: false, moods: e.moods, photos: e.photo_count, audio: e.audio_count });
      }
    }
    return out;
  }, [entries.data, vaultEntries.data, searchVault, drafts, vault, q, filter]);

  const open = (id: string) => router.push(`${pathname}?entry=${id}`);
  const create = (opts: { type?: EntryType; vault?: boolean } = {}) => {
    const sp = new URLSearchParams({ entry: newId(), new: "1", type: opts.type ?? "daily" });
    if (day) sp.set("date", day);
    if (opts.vault) sp.set("vault", "1");
    if (notebook) sp.set("journal", notebook);
    router.push(`${pathname}?${sp}`);
  };

  // Alt+N: new entry.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "n") { e.preventDefault(); create(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const groups = useMemo(() => {
    const g = new Map<string, ListItem[]>();
    for (const it of items) {
      const k = parseIso(it.date).toLocaleDateString(undefined, { month: "long", year: "numeric" });
      g.set(k, [...(g.get(k) ?? []), it]);
    }
    return [...g.entries()];
  }, [items]);

  const list = (
    <aside aria-label="Entries" className={`${selected ? "hidden lg:block" : ""} w-full flex-none lg:w-[320px]`}>
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-display text-3xl text-deep-burgundy">My Journal</h1>
        <div className="flex gap-1">
          <Link href="/app/journal/reflect" className="btn-ghost !px-3 !py-2 text-sm xl:hidden">Reflect</Link>
          <button type="button" className="btn-primary !px-4 !py-2 text-sm" onClick={() => create()} title="New entry (Alt+N)">
            <Icons.plus className="h-4 w-4" />New
          </button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <button type="button" className="chip-muted hover:bg-white" onClick={() => create({ type: "gratitude" })}>+ Gratitude</button>
        <button type="button" className="chip-muted hover:bg-white" onClick={() => create({ type: "future_letter" })}>+ Letter to future me</button>
        <button type="button" className="chip-muted hover:bg-white" onClick={() => create({ type: "unsent_letter" })}>+ Unsent letter</button>
        {vault.status?.configured && (
          <button type="button" className="chip-muted hover:bg-white" onClick={() => create({ vault: true })}>
            <Icons.lock className="h-3 w-3" />Vault entry
          </button>
        )}
      </div>

      <div className="mt-4 space-y-2">
        <label htmlFor="journal-search" className="sr-only">Search your journal</label>
        <div className="relative">
          <Icons.search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-rose" />
          <input id="journal-search" type="search" className="input-sm w-full pl-9" placeholder="Search words and titles"
            value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="sr-only" htmlFor="journal-filter">Show</label>
          <select id="journal-filter" className="input-sm" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            {FILTERS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
          <label className="sr-only" htmlFor="journal-type">Entry type</label>
          <select id="journal-type" className="input-sm" value={type} onChange={(e) => setType(e.target.value as EntryType | "")}>
            <option value="">Any type</option>
            {ENTRY_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          {(tags.data?.length ?? 0) > 0 && (
            <>
              <label className="sr-only" htmlFor="journal-tag">Tag</label>
              <select id="journal-tag" className="input-sm" value={tag} onChange={(e) => setTag(e.target.value)}>
                <option value="">Any tag</option>
                {tags.data!.map((t) => <option key={t.tag} value={t.tag}>#{t.tag} ({t.count})</option>)}
              </select>
            </>
          )}
          {(notebooks.data?.length ?? 0) > 1 && (
            <>
              <label className="sr-only" htmlFor="journal-notebook">Journal</label>
              <select id="journal-notebook" className="input-sm" value={notebook} onChange={(e) => setNotebook(e.target.value)}>
                <option value="">All journals</option>
                {notebooks.data!.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
              </select>
            </>
          )}
        </div>
        {day && (
          <p className="flex items-center justify-between rounded-md bg-soft-blush/60 px-3 py-1.5 text-xs text-deep-burgundy">
            Showing {parseIso(day).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
            <button type="button" className="font-medium underline" onClick={() => setDay(null)}>Show all</button>
          </p>
        )}
        {q && vault.status?.configured && (
          <p className="text-xs text-muted-rose">
            {vault.unlocked ? "Your 100 most recent Vault entries are searched on this device." : "Unlock your Vault to search its entries too."}
          </p>
        )}
      </div>

      <div className="mt-4" aria-live="polite">
        {entries.isError && items.length === 0 ? (
          <p className="card p-4 text-sm text-[#A30E19]">{journalError(entries.error, "Your entries couldn't be loaded.")}</p>
        ) : entries.isLoading && items.length === 0 ? (
          <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-white/60" />)}</div>
        ) : items.length === 0 ? (
          <div className="card p-6 text-center">
            <p className="font-display text-xl text-deep-burgundy">{q || filter !== "all" || day || type || tag ? "Nothing matches" : "A quiet page"}</p>
            <p className="mt-1 text-sm text-muted-rose">{q || filter !== "all" || day ? "Try another search or filter." : "Your first entry is just for you."}</p>
          </div>
        ) : (
          <div className="space-y-4">
            {groups.map(([label, its]) => (
              <section key={label} aria-label={label}>
                <h2 className="mb-1 px-1 text-xs font-semibold uppercase tracking-wider text-muted-rose">{label}</h2>
                <ul className="space-y-1">
                  {its.map((it) => (
                    <li key={it.id}>
                      <button type="button" onClick={() => open(it.id)} aria-current={selected === it.id ? "true" : undefined}
                        className={`w-full rounded-lg px-3 py-2.5 text-left transition ${selected === it.id ? "bg-white shadow-soft" : "hover:bg-white/70"}`}>
                        <span className="flex items-center gap-2 text-xs text-muted-rose">
                          {parseIso(it.date).toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}
                          {it.vault && <Icons.lock className="h-3 w-3" aria-label="Private Vault" />}
                          {it.summary?.is_pinned && <span className="chip-muted !px-1.5 !py-0">Pinned</span>}
                          {it.localOnly && <span className="chip-muted !px-1.5 !py-0">On this device</span>}
                          {it.moods.slice(-3).map((m, i) => <span key={i} aria-label={moodInfo(m).label}>{moodInfo(m).emoji}</span>)}
                          {it.photos > 0 && <span aria-label={`${it.photos} photos`}>📷</span>}
                          {it.audio > 0 && <span aria-label={`${it.audio} voice notes`}>🎙</span>}
                        </span>
                        <span className="mt-0.5 block truncate font-medium text-deep-burgundy">
                          {it.summary?.is_favourite && <span aria-label="Favourite">★ </span>}{it.title}
                        </span>
                        {it.excerpt && (!hidePreviews || it.sealed) && (
                          <span className="line-clamp-2 block text-sm text-charcoal/70">{it.excerpt}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {entries.data && entries.data.total > entries.data.items.length && (
              <p className="px-1 text-xs text-muted-rose">Showing the latest {entries.data.items.length} of {entries.data.total}. Narrow with search or the calendar.</p>
            )}
          </div>
        )}
      </div>
    </aside>
  );

  return (
    <div className="mx-auto flex max-w-[1500px] gap-8">
      {list}
      <div className={`${selected ? "block" : "hidden lg:block"} min-w-0 flex-1`}>
        {selected ? (
          <EntryEditor key={selected} entryId={selected} isNew={isNew} defaults={defaults} onOpen={open}
            onDeleted={() => router.push(pathname)} onBack={() => router.push(pathname)} />
        ) : (
          <div className="card mx-auto mt-4 max-w-xl p-10 text-center">
            <p className="eyebrow">Today&apos;s reflection</p>
            <p className="mt-3 font-display text-3xl text-deep-burgundy">{today ? promptForDay(today) : " "}</p>
            <button type="button" className="btn-primary mt-6" onClick={() => create()}>Start writing</button>
            <p className="mt-4 text-xs text-muted-rose">
              Private to you. Autosaves as you type, and keeps working offline.
              <span className="block">Shortcuts: Alt+N new entry · Ctrl+S save now · Ctrl+Shift+F full screen</span>
            </p>
          </div>
        )}
      </div>
      <div className="hidden w-[280px] flex-none space-y-4 xl:block">
        {month && <MiniCalendar month={month} setMonth={setMonth} selected={day} onSelect={setDay} />}
        <OnThisDayCard onOpen={open} />
        <nav aria-label="Journal tools" className="card space-y-1 p-3 text-sm">
          <Link href="/app/journal/moods" className="block rounded-md px-3 py-2 text-deep-burgundy hover:bg-soft-blush/60">Moods</Link>
          <Link href="/app/journal/reflect" className="block rounded-md px-3 py-2 text-deep-burgundy hover:bg-soft-blush/60">Reflect &amp; search by meaning</Link>
          <Link href="/app/journal/replay" className="block rounded-md px-3 py-2 text-deep-burgundy hover:bg-soft-blush/60">Life Replay</Link>
          <Link href="/app/journal/books" className="block rounded-md px-3 py-2 text-deep-burgundy hover:bg-soft-blush/60">Memory books</Link>
          <Link href="/app/capsules" className="block rounded-md px-3 py-2 text-deep-burgundy hover:bg-soft-blush/60">Time capsules</Link>
          <Link href="/app/journal/vault" className="flex items-center gap-2 rounded-md px-3 py-2 text-deep-burgundy hover:bg-soft-blush/60">
            <Icons.lock className="h-4 w-4" />Private Vault {vault.unlocked ? "· unlocked" : ""}
          </Link>
          <Link href="/app/settings#journal" className="block rounded-md px-3 py-2 text-deep-burgundy hover:bg-soft-blush/60">Export &amp; privacy</Link>
        </nav>
        <p className="px-1 text-xs text-muted-rose">
          Moods are only what you record. LLUVIA doesn&apos;t analyse or diagnose them.
        </p>
      </div>
    </div>
  );
}

export default function JournalPage() {
  return <Suspense fallback={null}><Workspace /></Suspense>;
}
