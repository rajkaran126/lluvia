"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { newIdempotencyKey } from "@lluvia/api-client";
import type { Contact, DuplicateSuggestion, MergeField } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { SOURCE_LABELS, errorMessage, relationshipLabel } from "@/lib/circle";
import { invalidateCircle, useDuplicates } from "@/lib/queries";

const FIELDS: { key: MergeField; label: string; show: (c: Contact) => string }[] = [
  { key: "display_name", label: "Name", show: (c) => c.display_name },
  { key: "nickname", label: "Nickname", show: (c) => c.nickname ?? "" },
  { key: "relationship_type", label: "Relationship", show: (c) => relationshipLabel(c) },
  { key: "organisation", label: "Organisation", show: (c) => c.organisation ?? "" },
  { key: "job_title", label: "Job title", show: (c) => c.job_title ?? "" },
];

function SuggestionCard({ s }: { s: DuplicateSuggestion }) {
  const qc = useQueryClient();
  const [a, b] = s.contacts;
  const [primary, setPrimary] = useState(a.id);
  const [choices, setChoices] = useState<Partial<Record<MergeField, string>>>({});
  const [confirm, setConfirm] = useState(false);
  const key = useRef(newIdempotencyKey());
  const other = primary === a.id ? b : a;
  const main = primary === a.id ? a : b;

  const merge = useMutation({
    mutationFn: () => {
      // display_name drives first/last name too, so keep them from the same record.
      const field_sources: Partial<Record<MergeField, string>> = { ...choices };
      if (choices.display_name) {
        field_sources.first_name = choices.display_name;
        field_sources.last_name = choices.display_name;
      }
      return api.contacts.merge({ primary_id: primary, merge_ids: [other.id], field_sources }, key.current);
    },
    onSuccess: () => { setConfirm(false); void invalidateCircle(qc); },
  });
  const dismiss = useMutation({
    mutationFn: () => api.contacts.dismissDuplicate(a.id, b.id),
    onSuccess: () => void invalidateCircle(qc),
  });

  const differing = FIELDS.filter((f) => f.show(a) && f.show(b) && f.show(a) !== f.show(b));
  const pick = (f: MergeField) => choices[f] ?? primary;

  return (
    <li className="card p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={s.strength === "strong" ? "chip-strong" : "chip-muted"}>
          {s.strength === "strong" ? "Very likely the same person" : "Possibly the same person"}
        </p>
        <p className="text-sm text-muted-rose">{s.reasons.join(" · ")}</p>
      </div>

      <fieldset className="mt-4">
        <legend className="label">Keep which profile as the main one?</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {[a, b].map((c) => (
            <label key={c.id} className={`cursor-pointer rounded-lg border p-4 transition ${primary === c.id ? "border-metallic-crimson bg-soft-blush/40" : "border-muted-rose/20 bg-white"}`}>
              <span className="flex items-start gap-3">
                <input type="radio" name={`primary-${a.id}-${b.id}`} className="mt-1 accent-[#C9184A]" checked={primary === c.id}
                  onChange={() => { setPrimary(c.id); setChoices({}); }} />
                <span className="min-w-0 text-sm">
                  <span className="block font-medium text-deep-burgundy">{c.display_name}</span>
                  <span className="block text-muted-rose">{relationshipLabel(c)}</span>
                  {c.phones.map((p) => <span key={p} className="block">{p}</span>)}
                  {c.emails.map((e) => <span key={e} className="block truncate">{e}</span>)}
                  <span className="mt-1 block text-xs text-muted-rose">{c.sources.map((x) => SOURCE_LABELS[x]).join(", ")}</span>
                  <Link href={`/app/circle/${c.id}`} target="_blank" className="mt-1 inline-block text-xs text-metallic-crimson underline">Open profile</Link>
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {differing.length > 0 && (
        <div className="mt-4 space-y-3">
          <p className="text-sm font-medium text-deep-burgundy">These details differ — choose which to keep:</p>
          {differing.map((f) => (
            <fieldset key={f.key} className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
              <legend className="w-28 float-left text-muted-rose">{f.label}</legend>
              {[main, other].map((c) => (
                <label key={c.id} className="flex items-center gap-2">
                  <input type="radio" name={`${f.key}-${a.id}-${b.id}`} className="accent-[#C9184A]" checked={pick(f.key) === c.id}
                    onChange={() => setChoices((m) => ({ ...m, [f.key]: c.id }))} />
                  {f.show(c)}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
      )}
      <p className="mt-4 text-xs text-muted-rose">
        Phones, emails, groups, occasions and notes from both are kept. Muse permissions follow the stricter of the two.
      </p>

      <FormError message={errorMessage(merge.error ?? dismiss.error)} />
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost border border-muted-rose/20" disabled={dismiss.isPending} onClick={() => dismiss.mutate()}>
          Not the same person
        </button>
        <button type="button" className="btn-primary px-5 py-2.5 text-sm" onClick={() => setConfirm(true)}>
          <Icons.merge className="h-4 w-4" />Merge
        </button>
      </div>
      <ConfirmDialog open={confirm} busy={merge.isPending} title={`Merge into ${main.display_name}?`}
        body={<>{other.display_name}&apos;s details will be combined into {main.display_name}&apos;s profile, and the separate entry removed. This can&apos;t be undone.</>}
        confirmLabel="Merge" onCancel={() => setConfirm(false)} onConfirm={() => merge.mutate()} />
    </li>
  );
}

export default function DuplicatesPage() {
  const dups = useDuplicates();
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/app/circle" className="text-sm text-metallic-crimson hover:underline">← My Circle</Link>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Review duplicates</h1>
        <p className="mt-1 text-charcoal/70">
          LLUVIA suggests people who share a phone number or email, or have the same name. Nothing is merged unless you choose to.
        </p>
      </div>
      {dups.isLoading ? (
        <div className="h-48 animate-pulse rounded-xl bg-soft-blush/50" />
      ) : dups.isError ? (
        <FormError message={errorMessage(dups.error)} />
      ) : !dups.data?.length ? (
        <div className="card p-10 text-center">
          <Icons.check className="mx-auto h-10 w-10 text-metallic-crimson" />
          <p className="mt-3 font-display text-2xl text-deep-burgundy">No duplicates found</p>
          <p className="mt-1 text-charcoal/70">Everyone in your Circle looks unique.</p>
        </div>
      ) : (
        <ul className="space-y-5">
          {dups.data.map((s) => <SuggestionCard key={`${s.contacts[0].id}-${s.contacts[1].id}`} s={s} />)}
        </ul>
      )}
    </div>
  );
}
