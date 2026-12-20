"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Template } from "@lluvia/contracts";
import { GREETING_OCCASION_LABELS, GREETING_OCCASIONS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { AIAvailabilityNote, AIUsageMeter } from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateWishes, useAIStatus, useCards, useGreetings, useTemplates } from "@/lib/queries";
import { languageLabel, occasionLabel, relativeTime } from "@/lib/wishes";

type Tab = "greetings" | "cards" | "templates";

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function GreetingsTab() {
  const [q, setQ] = useState("");
  const [favourite, setFavourite] = useState(false);
  const [occasion, setOccasion] = useState("");
  const query = { q: useDebounced(q).trim() || undefined, favourite: favourite || undefined, occasion: occasion || undefined, limit: 60 };
  const greetings = useGreetings(query);
  const items = greetings.data?.items ?? [];
  const filtered = Boolean(query.q || query.favourite || query.occasion);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <label htmlFor="g-search" className="sr-only">Search greetings</label>
          <Icons.search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-rose" />
          <input id="g-search" type="search" className="input-sm w-full pl-9" placeholder="Search text or names"
            value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label htmlFor="g-occasion" className="sr-only">Occasion</label>
        <select id="g-occasion" className="input-sm" value={occasion} onChange={(e) => setOccasion(e.target.value)}>
          <option value="">All occasions</option>
          {GREETING_OCCASIONS.map((o) => <option key={o} value={o}>{GREETING_OCCASION_LABELS[o]}</option>)}
        </select>
        <button type="button" aria-pressed={favourite} onClick={() => setFavourite((f) => !f)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-2 text-sm ${favourite ? "border-metallic-crimson bg-soft-blush text-deep-burgundy" : "border-muted-rose/25 bg-white text-charcoal/75"}`}>
          <Icons.star className={`h-4 w-4 ${favourite ? "fill-current text-metallic-crimson" : ""}`} />Favourites
        </button>
      </div>

      {greetings.isLoading ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-36 animate-pulse rounded-xl bg-white/60" />)}</div>
      ) : greetings.isError ? (
        <FormError message={errorMessage(greetings.error)} />
      ) : items.length === 0 ? (
        <div className="card mt-5 p-10 text-center">
          <h2 className="font-display text-2xl text-deep-burgundy">{filtered ? "Nothing matches" : "No greetings yet"}</h2>
          <p className="mt-2 text-charcoal/75">{filtered ? "Try another search or filter." : "Write your first one — with AI, from a template, or in your own words."}</p>
          {!filtered && <Link href="/app/wishes/new" className="btn-primary mt-5">Write a greeting</Link>}
        </div>
      ) : (
        <ul className="mt-5 grid gap-4 md:grid-cols-2">
          {items.map((g) => (
            <li key={g.id}>
              <Link href={`/app/wishes/${g.id}`} className="card block h-full p-5 transition hover:shadow-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-metallic-crimson">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-deep-burgundy">
                    {g.contact_name ?? g.recipient_name ?? "No recipient"} · {occasionLabel(g.occasion, g.custom_occasion)}
                  </p>
                  {g.is_favourite && <Icons.star className="h-4 w-4 flex-none fill-current text-metallic-crimson" />}
                </div>
                <p dir="auto" className="mt-2 line-clamp-3 whitespace-pre-wrap font-display text-[17px] leading-relaxed text-charcoal">
                  {g.body || <span className="italic text-muted-rose">Empty draft</span>}
                </p>
                <p className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-rose">
                  <span>{languageLabel(g.language)}</span><span aria-hidden="true">·</span><span>Edited {relativeTime(g.updated_at)}</span>
                  {g.scheduled_count > 0 && <span className="chip">Scheduled</span>}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CardsTab() {
  const cards = useCards();
  if (cards.isLoading) return <div className="h-40 animate-pulse rounded-xl bg-white/60" />;
  if (cards.isError) return <FormError message={errorMessage(cards.error)} />;
  const items = cards.data ?? [];
  return items.length === 0 ? (
    <div className="card p-10 text-center">
      <h2 className="font-display text-2xl text-deep-burgundy">No cards yet</h2>
      <p className="mt-2 text-charcoal/75">Design one from a template, with your own photos and words.</p>
      <Link href="/app/wishes/cards/new" className="btn-primary mt-5">Design a card</Link>
    </div>
  ) : (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((c) => (
        <li key={c.id}>
          <Link href={`/app/wishes/cards/${c.id}`} className="card flex items-center gap-3 p-4 hover:shadow-elevated">
            <span className="flex h-12 w-12 flex-none items-center justify-center rounded-lg bg-gradient-rose-pink text-white"><Icons.image className="h-6 w-6" /></span>
            <span className="min-w-0">
              <span className="block truncate font-medium text-deep-burgundy">{c.title}</span>
              <span className="text-xs text-muted-rose">Edited {relativeTime(c.updated_at)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function TemplatesTab() {
  const router = useRouter();
  const qc = useQueryClient();
  const greetingTemplates = useTemplates("greeting");
  const cardTemplates = useTemplates("card");
  const [deleting, setDeleting] = useState<Template | null>(null);
  const use = useMutation({
    mutationFn: (t: Template) => api.greetings.create({
      template_id: t.id, ...(t.occasion && (GREETING_OCCASIONS as readonly string[]).includes(t.occasion) ? { occasion: t.occasion as never } : {}),
      ...(t.language ? { language: t.language } : {}), ...(t.tone ? { tone: t.tone as never } : {}),
    }),
    onSuccess: (g) => { void invalidateWishes(qc); router.push(`/app/wishes/${g.id}`); },
  });
  const remove = useMutation({
    mutationFn: (t: Template) => api.templates.remove(t.id),
    onSuccess: () => { setDeleting(null); void invalidateWishes(qc); },
  });

  return (
    <div className="space-y-8">
      <section aria-labelledby="tg-title">
        <h2 id="tg-title" className="font-display text-2xl text-deep-burgundy">Greeting templates</h2>
        <p className="mt-1 text-sm text-muted-rose">Starting points you can change completely. “{"{name}"}” becomes their name.</p>
        <FormError message={errorMessage(use.error)} />
        <ul className="mt-4 grid gap-3 md:grid-cols-2">
          {(greetingTemplates.data ?? []).map((t) => (
            <li key={t.id} className="card flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-deep-burgundy">{t.title}</p>
                {t.is_own ? <span className="chip">Yours</span> : t.premium ? <span className="chip-strong">Plus</span> : t.occasion && <span className="chip-muted">{occasionLabel(t.occasion as never)}</span>}
              </div>
              <p dir="auto" className="mt-2 line-clamp-3 flex-1 whitespace-pre-wrap text-sm leading-relaxed text-charcoal/80">{t.locked ? "A LLUVIA Plus template." : t.body}</p>
              <div className="mt-3 flex gap-2">
                {t.locked ? <Link href="/app/settings/billing" className="btn-ghost px-4 py-2 text-sm">Get Plus</Link>
                  : <button type="button" className="btn-secondary px-4 py-2 text-sm" disabled={use.isPending} onClick={() => use.mutate(t)}>Use</button>}
                {t.is_own && <button type="button" className="btn-ghost text-[#A30E19]" onClick={() => setDeleting(t)}>Delete</button>}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="tc-title">
        <h2 id="tc-title" className="font-display text-2xl text-deep-burgundy">Card templates</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(cardTemplates.data ?? []).map((t) => (
            <li key={t.id} className="card flex flex-col p-4">
              <p className="font-medium text-deep-burgundy">{t.title}{t.premium && <span className="chip-strong ml-2">Plus</span>}</p>
              <p className="text-xs text-muted-rose">{t.is_own ? "Yours" : t.occasion ? occasionLabel(t.occasion as never) : "Any occasion"}</p>
              <div className="mt-3 flex gap-2">
                {t.locked ? <Link href="/app/settings/billing" className="btn-ghost px-4 py-2 text-sm">Get Plus</Link>
                  : <Link href={`/app/wishes/cards/new?template=${encodeURIComponent(t.id)}`} className="btn-secondary px-4 py-2 text-sm">Use</Link>}
                {t.is_own && <button type="button" className="btn-ghost text-[#A30E19]" onClick={() => setDeleting(t)}>Delete</button>}
              </div>
            </li>
          ))}
        </ul>
      </section>
      <ConfirmDialog open={Boolean(deleting)} title="Delete this template?" danger busy={remove.isPending} confirmLabel="Delete"
        body="Greetings and cards you already made from it aren't affected." onConfirm={() => deleting && remove.mutate(deleting)}
        onCancel={() => setDeleting(null)} />
    </div>
  );
}

function WishesHome() {
  const params = useSearchParams();
  const router = useRouter();
  const ai = useAIStatus();
  const tab = (["greetings", "cards", "templates"].includes(params.get("tab") ?? "") ? params.get("tab") : "greetings") as Tab;
  const setTab = (t: Tab) => router.replace(t === "greetings" ? "/app/wishes" : `/app/wishes?tab=${t}`, { scroll: false });
  const tabs: { id: Tab; label: string }[] = [{ id: "greetings", label: "Greetings" }, { id: "cards", label: "Cards" }, { id: "templates", label: "Templates" }];

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Wishes</p>
          <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Say it beautifully, in your own voice</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {ai.data?.available && <AIUsageMeter usage={ai.data.usage} />}
          <Link href="/app/wishes/voice" className="btn-secondary"><Icons.chat className="h-4 w-4" />Voice greetings</Link>
          <Link href="/app/wishes/cards/new" className="btn-secondary"><Icons.image className="h-4 w-4" />Design a card</Link>
          <Link href="/app/wishes/new" className="btn-primary"><Icons.plus className="h-4 w-4" />Write a greeting</Link>
        </div>
      </div>
      {ai.data?.simulated && <div className="mt-5"><AIAvailabilityNote status={ai.data} /></div>}

      <div role="tablist" aria-label="Wishes" className="mt-8 flex gap-1 border-b border-muted-rose/15"
        onKeyDown={(e) => {
          const i = tabs.findIndex((t) => t.id === tab);
          if (e.key === "ArrowRight") setTab(tabs[(i + 1) % tabs.length].id);
          if (e.key === "ArrowLeft") setTab(tabs[(i + tabs.length - 1) % tabs.length].id);
        }}>
        {tabs.map((t) => (
          <button key={t.id} id={`tab-${t.id}`} role="tab" type="button" aria-selected={tab === t.id} aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${tab === t.id ? "border-metallic-crimson text-deep-burgundy" : "border-transparent text-muted-rose hover:text-deep-burgundy"}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="pt-6">
        {tab === "greetings" ? <GreetingsTab /> : tab === "cards" ? <CardsTab /> : <TemplatesTab />}
      </div>
    </div>
  );
}

export default function WishesPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-6xl animate-pulse rounded-xl bg-white/60" />}>
      <WishesHome />
    </Suspense>
  );
}
