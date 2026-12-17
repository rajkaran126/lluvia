"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Memory, MemoryCategory } from "@lluvia/contracts";
import { MEMORY_CATEGORIES, MEMORY_CATEGORY_LABELS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { MemoryCard } from "@/components/memories/MemoryCard";
import { MemoryDialog } from "@/components/memories/MemoryDialog";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import {
  invalidateIntelligence, useContacts, useIntelligenceStatus, useMemories, useMemorySearch, usePreferences,
} from "@/lib/queries";

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

function MemoriesPage() {
  const params = useSearchParams();
  const qc = useQueryClient();
  const status = useIntelligenceStatus();
  const prefs = usePreferences();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [q, setQ] = useState("");
  const [byMeaning, setByMeaning] = useState(true);
  const [contactId, setContactId] = useState(params.get("contact") ?? "");
  const [category, setCategory] = useState<MemoryCategory | "">("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Memory | "new" | null>(null);
  const [deleting, setDeleting] = useState<Memory | null>(null);
  const dq = useDebounced(q.trim());

  const semanticOK = Boolean(status.data?.search.available && status.data.advanced_memory_on_plan);
  const useSemantic = semanticOK && byMeaning && dq.length > 0;
  const list = useMemories({ q: !useSemantic && dq ? dq : undefined, contact_id: contactId || undefined,
    category: category || undefined, limit: 100 });
  const search = useMemorySearch(useSemantic ? dq : "", contactId || undefined);
  const items = useMemo(() => {
    const rows = useSemantic ? (search.data?.items ?? []) : (list.data?.items ?? []);
    return category ? rows.filter((m) => m.category === category) : rows;
  }, [useSemantic, search.data, list.data, category]);

  const remove = useMutation({
    mutationFn: (id: string) => api.memories.remove(id),
    onSuccess: () => { setDeleting(null); void invalidateIntelligence(qc); },
  });
  const toggle = useMutation({
    mutationFn: (m: Memory) => api.memories.update(m.id, { version: m.version, ai_allowed: !m.ai_allowed }),
    onSuccess: () => void invalidateIntelligence(qc),
  });
  const bulk = useMutation({
    mutationFn: (allow: boolean) => api.memories.setAIAccess([...selected], allow),
    onSuccess: () => { setSelected(new Set()); void invalidateIntelligence(qc); },
  });

  const total = list.data?.total ?? 0;
  const limit = list.data?.limit ?? 0;
  const busy = useSemantic ? search.isFetching : list.isFetching;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Memories</p>
          <h1 className="font-display text-4xl text-deep-burgundy">Keep what you choose to keep.</h1>
          <p className="mt-2 max-w-xl text-charcoal/75">
            Moments and little facts about the people in your life. Only what you add or approve is kept here,
            and each one has its own AI switch.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setEditing("new")} disabled={limit > 0 && total >= limit}>
          <Icons.plus className="h-4 w-4" />Add a memory
        </button>
      </header>

      {prefs.data && !prefs.data.memory_ai_enabled && (
        <p role="status" className="rounded-lg border border-muted-rose/20 bg-white/70 px-4 py-3 text-sm text-charcoal/80">
          AI use of memories is off for your account, so greetings and Muse won&apos;t use any of these.
          Change it in <Link className="underline" href="/app/settings#intelligence">Settings</Link>.
        </p>
      )}

      <section aria-label="Find memories" className="card space-y-3 p-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
          <div>
            <label htmlFor="mem-q" className="sr-only">Search memories</label>
            <input id="mem-q" type="search" className="input" placeholder="Search memories" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div>
            <label htmlFor="mem-filter-person" className="sr-only">Person</label>
            <select id="mem-filter-person" className="input" value={contactId} onChange={(e) => setContactId(e.target.value)}>
              <option value="">Everyone</option>
              {contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="mem-filter-cat" className="sr-only">Kind</label>
            <select id="mem-filter-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value as MemoryCategory | "")}>
              <option value="">All kinds</option>
              {MEMORY_CATEGORIES.map((c) => <option key={c} value={c}>{MEMORY_CATEGORY_LABELS[c]}</option>)}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          {semanticOK ? (
            <label className="flex items-center gap-2">
              <input type="checkbox" className="accent-[#C9184A]" checked={byMeaning} onChange={(e) => setByMeaning(e.target.checked)} />
              <span>Search by meaning{status.data?.search.simulated && (
                <span className="text-muted-rose"> — development mode matches shared words, not meaning</span>)}</span>
            </label>
          ) : (
            <p className="text-muted-rose">
              {status.data?.advanced_memory_on_plan ? "Search by meaning isn't set up on this server; searching by words."
                : <>Searching by words. <Link href="/app/settings#plan" className="underline">Plus</Link> adds search by meaning.</>}
            </p>
          )}
          {limit > 0 && <p className="text-muted-rose">{total} of {limit} memories</p>}
        </div>
      </section>

      {selected.size > 0 && (
        <div role="region" aria-label="Selected memories" className="card flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
          <span>{selected.size} selected</span>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" disabled={bulk.isPending} onClick={() => bulk.mutate(false)}>Turn AI off for these</button>
            <button type="button" className="btn-ghost" disabled={bulk.isPending} onClick={() => bulk.mutate(true)}>Allow AI</button>
            <button type="button" className="btn-ghost" onClick={() => setSelected(new Set())}>Clear</button>
          </div>
        </div>
      )}
      <FormError message={errorMessage(remove.error ?? toggle.error ?? bulk.error)} />

      <div aria-live="polite" aria-busy={busy}>
        {items.length === 0 && !busy ? (
          <div className="card p-8 text-center">
            <Icons.memories className="mx-auto h-10 w-10 text-metallic-crimson" />
            <p className="mt-3 text-charcoal/80">
              {dq || contactId || category ? "No memories match." : "No memories yet. Add one here, from a person's page, or keep a line from your diary."}
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {items.map((m) => (
              <MemoryCard key={m.id} m={m} selected={selected.has(m.id)}
                onSelect={(v) => setSelected((s) => { const n = new Set(s); if (v) n.add(m.id); else n.delete(m.id); return n; })}
                onEdit={() => setEditing(m)} onDelete={() => setDeleting(m)} onToggleAI={() => toggle.mutate(m)} />
            ))}
          </ul>
        )}
      </div>

      <MemoryDialog open={editing !== null} editing={editing === "new" ? null : editing}
        initial={editing === "new" && contactId ? { contact_id: contactId } : undefined} onClose={() => setEditing(null)} />
      <ConfirmDialog open={deleting !== null} title="Delete this memory?" danger busy={remove.isPending}
        body={<>“{deleting?.title}” will be deleted permanently. Diary entries it came from aren&apos;t affected.</>}
        confirmLabel="Delete" onConfirm={() => deleting && remove.mutate(deleting.id)} onCancel={() => setDeleting(null)} />
    </div>
  );
}

export default function Page() {
  return <Suspense><MemoriesPage /></Suspense>;
}
