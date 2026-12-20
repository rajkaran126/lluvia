"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { BulkActionName, Contact, ContactGroup, ContactListQuery, RelationshipType } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import {
  KIND_LABELS, RELATIONSHIPS, SOURCE_LABELS, errorMessage, formatPartialDate, initials, relationshipLabel, whenLabel,
} from "@/lib/circle";
import { isContactPickerSupported } from "@/lib/contactPicker";
import { invalidateCircle, useContact, useContacts, useDuplicates, useGroups } from "@/lib/queries";

const VIEW_KEY = "lluvia.circle.view";

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Avatar({ name, size = "h-10 w-10 text-base" }: { name: string; size?: string }) {
  return (
    <span aria-hidden="true" className={`flex flex-none items-center justify-center rounded-full bg-gradient-rose-pink font-display text-white ${size}`}>
      {initials(name)}
    </span>
  );
}

function NextOccasion({ c }: { c: Contact }) {
  const o = c.next_occasion;
  if (!o || !o.next_date) return <span className="text-muted-rose/70">—</span>;
  return (
    <span className="whitespace-nowrap">
      {KIND_LABELS[o.kind]} · <span className={o.days_until !== null && o.days_until <= 7 ? "font-medium text-metallic-crimson" : ""}>{whenLabel(o.days_until)}</span>
    </span>
  );
}

function LimitMeter({ used, limit }: { used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="min-w-[160px]">
      <div className="flex justify-between text-xs text-muted-rose">
        <span>{used} of {limit} people</span>
        {used >= limit && <Link href="/app/settings/billing" className="font-medium text-metallic-crimson hover:underline">Upgrade</Link>}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-soft-blush" role="progressbar" aria-label="People in your Circle"
        aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit}>
        <div className={`h-full rounded-full ${pct >= 100 ? "bg-[#C1121F]" : "bg-metallic-crimson"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function GroupsPanel({ groups, active, onSelect }: { groups: ContactGroup[]; active: string | null; onSelect: (id: string | null) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<ContactGroup | null>(null);
  const create = useMutation({
    mutationFn: (n: string) => api.groups.create(n),
    onSuccess: () => { setName(""); void invalidateCircle(qc); },
  });
  const rename = useMutation({
    mutationFn: (g: { id: string; name: string; version: number }) => api.groups.rename(g.id, g.name, g.version),
    onSuccess: () => { setEditing(null); void invalidateCircle(qc); },
    onError: () => void invalidateCircle(qc),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.groups.remove(id),
    onSuccess: (_, id) => { setDeleting(null); if (active === id) onSelect(null); void invalidateCircle(qc); },
  });
  const err = errorMessage(create.error ?? rename.error ?? remove.error);
  // On phones the panel folds away so people stay near the top of the screen.
  const [open, setOpen] = useState(false);
  const activeName = groups.find((g) => g.id === active)?.name ?? "Everyone";

  return (
    <section aria-labelledby="groups-title" className="card p-4">
      <h2 id="groups-title" className="hidden px-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-rose lg:block">Groups</h2>
      <button type="button" className="flex w-full items-center justify-between px-2 text-sm lg:hidden" aria-expanded={open}
        aria-controls="groups-body" onClick={() => setOpen((o) => !o)}>
        <span><span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-rose">Groups</span>
          <span className="ml-2 font-medium text-deep-burgundy">{activeName}</span></span>
        <Icons.expand className={`h-4 w-4 text-muted-rose transition ${open ? "rotate-90" : ""}`} />
      </button>
      <div id="groups-body" className={`${open ? "" : "hidden"} lg:block`}>
      <ul className="mt-2 space-y-0.5">
        <li>
          <button type="button" aria-pressed={active === null} onClick={() => onSelect(null)}
            className={`w-full rounded-md px-2 py-1.5 text-left text-sm ${active === null ? "bg-soft-blush font-medium text-deep-burgundy" : "text-charcoal/80 hover:bg-white"}`}>
            Everyone
          </button>
        </li>
        {groups.map((g) => (
          <li key={g.id} className="group/row flex items-center gap-1">
            {editing?.id === g.id ? (
              <form className="flex flex-1 gap-1" onSubmit={(e) => {
                e.preventDefault();
                if (editing.name.trim()) rename.mutate({ id: g.id, name: editing.name.trim(), version: g.version });
              }}>
                <label htmlFor={`rename-${g.id}`} className="sr-only">Rename {g.name}</label>
                <input id={`rename-${g.id}`} autoFocus className="input-sm min-w-0 flex-1 py-1" value={editing.name} maxLength={60}
                  onChange={(e) => setEditing({ id: g.id, name: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); }} />
                <button type="submit" className="btn-ghost px-2 py-1" aria-label="Save name"><Icons.check className="h-4 w-4" /></button>
              </form>
            ) : (
              <>
                <button type="button" aria-pressed={active === g.id} onClick={() => onSelect(g.id)}
                  className={`flex flex-1 items-center justify-between rounded-md px-2 py-1.5 text-left text-sm ${active === g.id ? "bg-soft-blush font-medium text-deep-burgundy" : "text-charcoal/80 hover:bg-white"}`}>
                  <span className="truncate">{g.name}</span>
                  <span className="text-xs text-muted-rose">{g.member_count}</span>
                </button>
                <button type="button" className="rounded p-1 text-muted-rose hover:text-deep-burgundy" aria-label={`Rename ${g.name}`}
                  onClick={() => setEditing({ id: g.id, name: g.name })}><Icons.pen className="h-3.5 w-3.5" /></button>
                <button type="button" className="rounded p-1 text-muted-rose hover:text-[#A30E19]" aria-label={`Delete group ${g.name}`}
                  onClick={() => setDeleting(g)}><Icons.trash className="h-3.5 w-3.5" /></button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="mt-3 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (name.trim()) create.mutate(name.trim()); }}>
        <label htmlFor="new-group" className="sr-only">New group name</label>
        <input id="new-group" className="input-sm min-w-0 flex-1 py-1.5" placeholder="New group" value={name} maxLength={60}
          onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn-ghost px-2" aria-label="Create group" disabled={!name.trim() || create.isPending}>
          <Icons.plus className="h-4 w-4" />
        </button>
      </form>
      {err && <p role="alert" className="mt-2 px-1 text-xs text-[#A30E19]">{err}</p>}
      </div>
      <ConfirmDialog open={Boolean(deleting)} title={`Delete “${deleting?.name}”?`} danger busy={remove.isPending}
        body="The group is removed. The people in it stay in your Circle." confirmLabel="Delete group"
        onCancel={() => setDeleting(null)} onConfirm={() => deleting && remove.mutate(deleting.id)} />
    </section>
  );
}

function PreviewPane({ id }: { id: string | null }) {
  const { data, isLoading } = useContact(id);
  if (!id) {
    return <p className="p-6 text-sm text-muted-rose">Select someone to see their details here.</p>;
  }
  if (isLoading || !data) return <div className="m-6 h-48 animate-pulse rounded-lg bg-soft-blush/50" />;
  return (
    <div className="p-6">
      <div className="flex items-center gap-3">
        <Avatar name={data.display_name} size="h-14 w-14 text-xl" />
        <div className="min-w-0">
          <p className="truncate font-display text-2xl text-deep-burgundy">{data.display_name}</p>
          <p className="text-sm text-muted-rose">{relationshipLabel(data)}{data.nickname ? ` · “${data.nickname}”` : ""}</p>
        </div>
      </div>
      <dl className="mt-5 space-y-3 text-sm">
        {data.phones.map((p) => (
          <div key={p} className="flex items-center gap-2"><dt className="sr-only">Phone</dt><Icons.phone className="h-4 w-4 text-muted-rose" /><dd>{p}</dd></div>
        ))}
        {data.emails.map((e) => (
          <div key={e} className="flex items-center gap-2"><dt className="sr-only">Email</dt><Icons.mail className="h-4 w-4 text-muted-rose" /><dd className="truncate">{e}</dd></div>
        ))}
        {data.occasions.filter((o) => o.next_date).map((o) => (
          <div key={o.id} className="flex items-center gap-2">
            <dt className="sr-only">{KIND_LABELS[o.kind]}</dt><Icons.cake className="h-4 w-4 text-muted-rose" />
            <dd>{KIND_LABELS[o.kind]} · {formatPartialDate(o)} <span className="text-muted-rose">({whenLabel(o.days_until)})</span></dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs text-muted-rose">From: {data.sources.map((s) => SOURCE_LABELS[s]).join(", ") || "—"}</p>
      <Link href={`/app/circle/${data.id}`} className="btn-secondary mt-5 w-full py-2.5 text-sm">Open profile</Link>
    </div>
  );
}

export default function CirclePage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [relationship, setRelationship] = useState<RelationshipType | "">("");
  const [groupId, setGroupId] = useState<string | null>(null);
  const [favourite, setFavourite] = useState(false);
  const [archived, setArchived] = useState<"exclude" | "only">("exclude");
  const [sort, setSort] = useState<NonNullable<ContactListQuery["sort"]>>("name");
  const [view, setView] = useState<"table" | "grid">("table");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [bulkGroup, setBulkGroup] = useState("");
  const [announce, setAnnounce] = useState("");
  const [pickerSupported, setPickerSupported] = useState(false);

  useEffect(() => {
    setPickerSupported(isContactPickerSupported());
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === "grid" || v === "table") setView(v);
    } catch {}
  }, []);

  const query: ContactListQuery = {
    q: q || undefined, relationship: relationship || undefined, group_id: groupId ?? undefined,
    favourite: favourite || undefined, archived, sort, limit: 200,
  };
  const contacts = useContacts(query);
  const groups = useGroups();
  const duplicates = useDuplicates();
  const items = useMemo(() => contacts.data?.items ?? [], [contacts.data]);

  // Drop selections that are no longer visible (filtered out, deleted on another device…).
  useEffect(() => {
    setSelected((s) => {
      const visible = new Set(items.map((c) => c.id));
      const next = new Set([...s].filter((id) => visible.has(id)));
      return next.size === s.size ? s : next;
    });
  }, [items]);

  const bulk = useMutation({
    mutationFn: ({ action, group }: { action: BulkActionName; group?: string }) => api.contacts.bulk(action, [...selected], group),
    onSuccess: (res, { action }) => {
      const verb: Record<BulkActionName, string> = {
        archive: "archived", unarchive: "restored", delete: "deleted", favourite: "marked as favourite",
        unfavourite: "removed from favourites", add_to_group: "added to the group", remove_from_group: "removed from the group",
      };
      setAnnounce(`${res.affected} ${res.affected === 1 ? "person" : "people"} ${verb[action]}.`);
      setSelected(new Set());
      setConfirmDelete(false);
      setBulkGroup("");
      void invalidateCircle(qc);
    },
  });

  const allSelected = items.length > 0 && items.every((c) => selected.has(c.id));
  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const setViewMode = (v: "table" | "grid") => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch {}
  };

  const used = contacts.data?.contacts_used ?? 0;
  const limit = contacts.data?.contacts_limit ?? 0;
  const atLimit = Boolean(contacts.data) && used >= limit;
  const dupCount = duplicates.data?.length ?? 0;
  const filtersActive = Boolean(q || relationship || groupId || favourite || archived !== "exclude");
  const activeGroup = groups.data?.find((g) => g.id === groupId);

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">LLUVIA Circle</p>
          <h1 className="mt-1 font-display text-4xl text-deep-burgundy">My Circle</h1>
          <p className="mt-1 text-charcoal/70">Remember the people who matter.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {contacts.data && <LimitMeter used={used} limit={limit} />}
          {atLimit ? (
            <span className="btn-primary cursor-not-allowed opacity-60" aria-disabled="true" title="Your Circle is full on this plan">
              <Icons.plus className="h-4 w-4" /> Create Contact
            </span>
          ) : (
            <Link href="/app/circle/create" className="btn-primary"><Icons.plus className="h-4 w-4" /> Create Contact</Link>
          )}
        </div>
      </header>

      <nav aria-label="More ways to add people" className="flex flex-wrap gap-2">
        <Link href="/app/circle/import" className="btn-ghost border border-muted-rose/20 bg-white/60">
          <Icons.upload className="h-4 w-4" /> Import CSV or vCard
        </Link>
        {pickerSupported && (
          <Link href="/app/circle/import?source=picker" className="btn-ghost border border-muted-rose/20 bg-white/60">
            <Icons.phone className="h-4 w-4" /> Choose from phone contacts
          </Link>
        )}
        <Link href="/app/circle/duplicates" className="btn-ghost border border-muted-rose/20 bg-white/60">
          <Icons.merge className="h-4 w-4" /> Review duplicates
          {dupCount > 0 && <span className="chip-strong">{dupCount}</span>}
        </Link>
      </nav>

      <p className="sr-only" role="status" aria-live="polite">{announce}</p>

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[220px_minmax(0,1fr)_320px]">
        <aside className="space-y-4">
          <GroupsPanel groups={groups.data ?? []} active={groupId} onSelect={setGroupId} />
        </aside>

        <section aria-labelledby="people-title" className="min-w-0 space-y-4">
          <h2 id="people-title" className="sr-only">People{activeGroup ? ` in ${activeGroup.name}` : ""}</h2>
          <div className="card flex flex-wrap items-center gap-2 p-3">
            <div className="relative min-w-[200px] flex-1">
              <Icons.search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-rose" />
              <label htmlFor="circle-search" className="sr-only">Search your Circle</label>
              <input id="circle-search" type="search" className="input-sm w-full pl-9" placeholder="Search names, emails, phone numbers…"
                value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <label htmlFor="f-rel" className="sr-only">Relationship</label>
            <select id="f-rel" className="input-sm" value={relationship} onChange={(e) => setRelationship(e.target.value as RelationshipType | "")}>
              <option value="">All relationships</option>
              {RELATIONSHIPS.map((r) => <option key={r.value} value={r.value}>{r.label.replace("…", "")}</option>)}
            </select>
            <label htmlFor="f-arch" className="sr-only">Show</label>
            <select id="f-arch" className="input-sm" value={archived} onChange={(e) => setArchived(e.target.value as "exclude" | "only")}>
              <option value="exclude">Active</option>
              <option value="only">Archived</option>
            </select>
            <label htmlFor="f-sort" className="sr-only">Sort by</label>
            <select id="f-sort" className="input-sm" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
              <option value="name">Name A–Z</option>
              <option value="next_occasion">Next occasion</option>
              <option value="recent">Recently added</option>
              <option value="updated">Recently updated</option>
            </select>
            <button type="button" aria-pressed={favourite} onClick={() => setFavourite((f) => !f)}
              className={`btn-ghost border px-3 py-1.5 ${favourite ? "border-metallic-crimson bg-soft-blush" : "border-muted-rose/20"}`}>
              <Icons.star className="h-4 w-4" /> Favourites
            </button>
            <div className="ml-auto flex rounded-full border border-muted-rose/20 p-0.5" role="group" aria-label="Layout">
              <button type="button" aria-pressed={view === "table"} aria-label="Table view" onClick={() => setViewMode("table")}
                className={`rounded-full p-1.5 ${view === "table" ? "bg-soft-blush text-deep-burgundy" : "text-muted-rose"}`}><Icons.list className="h-4 w-4" /></button>
              <button type="button" aria-pressed={view === "grid"} aria-label="Card view" onClick={() => setViewMode("grid")}
                className={`rounded-full p-1.5 ${view === "grid" ? "bg-soft-blush text-deep-burgundy" : "text-muted-rose"}`}><Icons.grid className="h-4 w-4" /></button>
            </div>
          </div>

          {selected.size > 0 && (
            <div role="region" aria-label="Bulk actions" className="card sticky top-20 z-10 flex flex-wrap items-center gap-2 border-metallic-crimson/30 p-3">
              <span className="px-2 text-sm font-medium text-deep-burgundy">{selected.size} selected</span>
              {archived === "only" ? (
                <button type="button" className="btn-ghost" onClick={() => bulk.mutate({ action: "unarchive" })}>Restore</button>
              ) : (
                <button type="button" className="btn-ghost" onClick={() => bulk.mutate({ action: "archive" })}><Icons.archive className="h-4 w-4" />Archive</button>
              )}
              <button type="button" className="btn-ghost" onClick={() => bulk.mutate({ action: "favourite" })}><Icons.star className="h-4 w-4" />Favourite</button>
              <button type="button" className="btn-ghost" onClick={() => bulk.mutate({ action: "unfavourite" })}>Unfavourite</button>
              {(groups.data?.length ?? 0) > 0 && (
                <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); if (bulkGroup) bulk.mutate({ action: "add_to_group", group: bulkGroup }); }}>
                  <label htmlFor="bulk-group" className="sr-only">Add to group</label>
                  <select id="bulk-group" className="input-sm py-1.5" value={bulkGroup} onChange={(e) => setBulkGroup(e.target.value)}>
                    <option value="">Add to group…</option>
                    {groups.data!.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select>
                  <button type="submit" className="btn-ghost px-3" disabled={!bulkGroup}>Add</button>
                </form>
              )}
              {activeGroup && (
                <button type="button" className="btn-ghost" onClick={() => bulk.mutate({ action: "remove_from_group", group: activeGroup.id })}>
                  Remove from {activeGroup.name}
                </button>
              )}
              <button type="button" className="btn-ghost text-[#A30E19]" onClick={() => setConfirmDelete(true)}><Icons.trash className="h-4 w-4" />Delete</button>
              <button type="button" className="btn-ghost ml-auto" onClick={() => setSelected(new Set())}>Clear</button>
            </div>
          )}
          <FormError message={errorMessage(bulk.error)} />

          {contacts.isLoading ? (
            <div className="card space-y-3 p-6">{[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse rounded bg-soft-blush/60" />)}</div>
          ) : contacts.isError ? (
            <div className="card p-8 text-center">
              <p className="text-charcoal/80">{errorMessage(contacts.error)}</p>
              <button type="button" className="btn-secondary mt-4" onClick={() => contacts.refetch()}>Try again</button>
            </div>
          ) : items.length === 0 ? (
            <div className="card p-10 text-center">
              <Icons.users className="mx-auto h-10 w-10 text-metallic-rose-gold" />
              {filtersActive ? (
                <>
                  <p className="mt-3 font-display text-2xl text-deep-burgundy">No one matches</p>
                  <p className="mt-1 text-charcoal/70">Try a different search or clear the filters.</p>
                  <button type="button" className="btn-secondary mt-5" onClick={() => {
                    setSearch(""); setRelationship(""); setGroupId(null); setFavourite(false); setArchived("exclude");
                  }}>Clear filters</button>
                </>
              ) : (
                <>
                  <p className="mt-3 font-display text-2xl text-deep-burgundy">Your Circle is waiting</p>
                  <p className="mx-auto mt-1 max-w-md text-charcoal/70">Add the people who matter and their special days. Importing a contact never sends them anything.</p>
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <Link href="/app/circle/create" className="btn-primary">Create Contact</Link>
                    <Link href="/app/circle/import" className="btn-secondary">Import contacts</Link>
                  </div>
                </>
              )}
            </div>
          ) : view === "table" ? (
            <div className="card overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">People in your Circle</caption>
                <thead className="border-b border-muted-rose/10 text-xs uppercase tracking-wide text-muted-rose">
                  <tr>
                    <th scope="col" className="w-10 px-4 py-3">
                      <input type="checkbox" className="h-4 w-4 accent-[#C9184A]" aria-label="Select everyone shown" checked={allSelected}
                        onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((c) => c.id)))} />
                    </th>
                    <th scope="col" className="px-2 py-3 font-semibold">Name</th>
                    <th scope="col" className="hidden px-2 py-3 font-semibold sm:table-cell">Relationship</th>
                    <th scope="col" className="hidden px-2 py-3 font-semibold md:table-cell">Contact</th>
                    <th scope="col" className="px-2 py-3 font-semibold">Next occasion</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-muted-rose/10">
                  {items.map((c) => (
                    <tr key={c.id} onClick={() => setPreviewId(c.id)}
                      className={`cursor-default transition hover:bg-soft-blush/40 ${previewId === c.id ? "bg-soft-blush/50" : ""}`}>
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" className="h-4 w-4 accent-[#C9184A]" aria-label={`Select ${c.display_name}`}
                          checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={c.display_name} size="h-9 w-9 text-sm" />
                          <div className="min-w-0">
                            <Link href={`/app/circle/${c.id}`} className="font-medium text-deep-burgundy hover:underline" onClick={(e) => e.stopPropagation()}>
                              {c.display_name}
                            </Link>
                            {c.is_favourite && <Icons.star className="ml-1 inline h-3.5 w-3.5 fill-metallic-crimson text-metallic-crimson" />}
                            {c.is_favourite && <span className="sr-only"> (favourite)</span>}
                            {c.archived && <span className="chip-muted ml-2">Archived</span>}
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-2 py-3 text-charcoal/80 sm:table-cell">{relationshipLabel(c)}</td>
                      <td className="hidden max-w-[220px] truncate px-2 py-3 text-charcoal/70 md:table-cell">{c.phones[0] ?? c.emails[0] ?? "—"}</td>
                      <td className="px-2 py-3 text-charcoal/80"><NextOccasion c={c} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {items.map((c) => (
                <li key={c.id} className={`card relative p-5 transition hover:shadow-elevated ${selected.has(c.id) ? "ring-2 ring-metallic-crimson/40" : ""}`}>
                  <input type="checkbox" className="absolute right-4 top-4 h-4 w-4 accent-[#C9184A]" aria-label={`Select ${c.display_name}`}
                    checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                  <div className="flex items-center gap-3 pr-6">
                    <Avatar name={c.display_name} size="h-12 w-12 text-lg" />
                    <div className="min-w-0">
                      <Link href={`/app/circle/${c.id}`} className="block truncate font-medium text-deep-burgundy hover:underline">{c.display_name}</Link>
                      <p className="text-sm text-muted-rose">{relationshipLabel(c)}{c.is_favourite ? " · ★" : ""}</p>
                    </div>
                  </div>
                  <p className="mt-4 text-sm text-charcoal/80"><NextOccasion c={c} /></p>
                  {c.archived && <span className="chip-muted mt-2">Archived</span>}
                </li>
              ))}
            </ul>
          )}
          {contacts.data && items.length > 0 && (
            <p className="text-sm text-muted-rose">Showing {items.length} of {contacts.data.total}</p>
          )}
        </section>

        <aside aria-label="Contact preview" className="card sticky top-20 hidden h-fit xl:block">
          <PreviewPane id={previewId ?? items[0]?.id ?? null} />
        </aside>
      </div>

      <ConfirmDialog open={confirmDelete} danger busy={bulk.isPending}
        title={`Delete ${selected.size} ${selected.size === 1 ? "person" : "people"}?`}
        body={<>They&apos;ll be removed from your Circle along with their occasions. This can&apos;t be undone in the app, and their details are permanently erased within 30 days. To keep them out of the way without deleting, choose <strong>Archive</strong> instead.</>}
        confirmLabel="Delete" onCancel={() => setConfirmDelete(false)} onConfirm={() => bulk.mutate({ action: "delete" })} />
    </div>
  );
}
