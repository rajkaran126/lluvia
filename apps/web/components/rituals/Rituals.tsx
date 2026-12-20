"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Ritual, RitualKind } from "@lluvia/contracts";
import { RITUAL_KIND_LABELS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateAdvanced, useContacts, useEntitlements, useRituals } from "@/lib/queries";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const cadence = (r: Ritual) => r.recurrence === "weekly" ? `Every ${r.weekdays.map((d) => DAYS[d - 1]).join(", ")}`
  : r.recurrence === "monthly" ? "Every month" : r.recurrence === "yearly" ? "Every year" : "";

function RitualCard({ r }: { r: Ritual }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onSuccess: () => { setNote(""); setOpen(false); void invalidateAdvanced(qc); } });
  return (
    <li className="card space-y-2 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium text-deep-burgundy">{r.title}</p>
          <p className="text-sm text-muted-rose">{RITUAL_KIND_LABELS[r.kind]}{r.contact_name ? ` · ${r.contact_name}` : ""} · {cadence(r)}{r.at ? ` at ${r.at}` : ""}{r.active ? "" : " · paused"}</p>
        </div>
        <span className="text-sm text-charcoal/75">{r.last_done_at ? `Last: ${new Date(r.last_done_at).toLocaleDateString()}` : "Not done yet"}</span>
      </div>
      {r.note && <p className="text-sm text-charcoal/80">{r.note}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary !px-4 !py-2 text-sm" aria-expanded={open} onClick={() => setOpen(!open)}><Icons.check className="h-4 w-4" />Mark done</button>
        <button type="button" className="btn-ghost text-sm" onClick={() => act.mutate(() => api.rituals.update(r.id, { version: r.version, active: !r.active }))}>{r.active ? "Pause reminders" : "Resume"}</button>
        <button type="button" className="btn-ghost text-sm text-[#A30E19]" onClick={() => act.mutate(() => api.rituals.remove(r.id))} aria-label={`Delete ${r.title}`}>Delete</button>
      </div>
      {open && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate(() => api.rituals.done(r.id, note)); }}>
          <label htmlFor={`n-${r.id}`} className="sr-only">A note (optional)</label>
          <input id={`n-${r.id}`} className="input-sm flex-1" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note for later (optional)" />
          <button type="submit" className="btn-primary !px-4 !py-2 text-sm" disabled={act.isPending}>Save</button>
        </form>
      )}
      {r.recent.length > 0 && (
        <details className="text-sm"><summary className="cursor-pointer text-muted-rose">Recent ({r.times_done} in all)</summary>
          <ul className="mt-1 space-y-0.5">{r.recent.map((l) => <li key={l.id}>{new Date(`${l.done_on}T00:00`).toLocaleDateString()}{l.note ? ` — ${l.note}` : ""}</li>)}</ul>
        </details>
      )}
      <FormError message={errorMessage(act.error)} />
    </li>
  );
}

export function RitualsManager({ contactId, compact = false }: { contactId?: string; compact?: boolean }) {
  const qc = useQueryClient();
  const ent = useEntitlements();
  const rituals = useRituals(contactId);
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<RitualKind>("call");
  const [who, setWho] = useState(contactId ?? "");
  const [rec, setRec] = useState<"weekly" | "monthly" | "yearly">("weekly");
  const [days, setDays] = useState<number[]>([7]);
  const [start, setStart] = useState(new Date().toISOString().slice(0, 10));
  const [at, setAt] = useState("19:00");
  const create = useMutation({
    mutationFn: () => api.rituals.create({ title: title.trim(), kind, contact_id: who || null, recurrence: rec,
      weekdays: rec === "weekly" ? days : [], start_date: start, at }),
    onSuccess: () => { setAdding(false); setTitle(""); void invalidateAdvanced(qc); },
  });
  const onPlan = ent.data?.features.recurring_scheduling;
  return (
    <div className="space-y-3">
      {(rituals.data?.length ?? 0) === 0 && !adding && (
        <p className="text-sm text-charcoal/75">{compact ? "No rituals yet." : "Rituals are the small things you do again and again — a Sunday call, a monthly thank-you, a yearly tradition. LLUVIA reminds you; there are no streaks to keep."}</p>
      )}
      <ul className="space-y-3">{rituals.data?.map((r) => <RitualCard key={r.id} r={r} />)}</ul>
      {ent.data && !onPlan ? (
        <p className="text-sm text-muted-rose">Rituals repeat, and repeating reminders are part of <Link href="/app/settings/billing" className="underline">LLUVIA Plus</Link>.</p>
      ) : !adding ? (
        <button type="button" className="btn-secondary !px-4 !py-2 text-sm" onClick={() => setAdding(true)}><Icons.plus className="h-4 w-4" />Add a ritual</button>
      ) : (
        <form className="card grid gap-3 p-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <div className="sm:col-span-2"><label htmlFor="r-title" className="label">What</label>
            <input id="r-title" className="input" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sunday call with Amma" /></div>
          <div><label htmlFor="r-kind" className="label">Kind</label>
            <select id="r-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as RitualKind)}>
              {(Object.keys(RITUAL_KIND_LABELS) as RitualKind[]).map((k) => <option key={k} value={k}>{RITUAL_KIND_LABELS[k]}</option>)}</select></div>
          {!contactId && <div><label htmlFor="r-who" className="label">With</label>
            <select id="r-who" className="input" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">—</option>{contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}</select></div>}
          <div><label htmlFor="r-rec" className="label">How often</label>
            <select id="r-rec" className="input" value={rec} onChange={(e) => setRec(e.target.value as typeof rec)}>
              <option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></div>
          {rec === "weekly" && (
            <fieldset className="sm:col-span-2"><legend className="label">On</legend>
              <div className="flex flex-wrap gap-2">{DAYS.map((d, i) => (
                <label key={d} className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${days.includes(i + 1) ? "border-metallic-crimson bg-soft-blush" : "border-muted-rose/25"}`}>
                  <input type="checkbox" className="sr-only" checked={days.includes(i + 1)}
                    onChange={(e) => setDays(e.target.checked ? [...days, i + 1] : days.filter((x) => x !== i + 1))} />{d}</label>
              ))}</div></fieldset>
          )}
          <div><label htmlFor="r-start" className="label">Starting</label><input id="r-start" type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></div>
          <div><label htmlFor="r-at" className="label">Remind me at</label><input id="r-at" type="time" className="input" value={at} onChange={(e) => setAt(e.target.value)} /></div>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" className="btn-primary" disabled={create.isPending || !title.trim() || (rec === "weekly" && days.length === 0)}>Add ritual</button>
            <button type="button" className="btn-ghost" onClick={() => setAdding(false)}>Cancel</button>
          </div>
          <div className="sm:col-span-2"><FormError message={errorMessage(create.error)} /></div>
        </form>
      )}
      <FormError message={errorMessage(rituals.error)} />
    </div>
  );
}
