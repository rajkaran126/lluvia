"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { newIdempotencyKey } from "@lluvia/api-client";
import type {
  ImportCandidate, ImportCommitItem, ImportField, ImportPreview, ImportPreviewItem, ImportSource, ImportSummary,
} from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { SOURCE_LABELS, errorMessage, formatPartialDate } from "@/lib/circle";
import { isContactPickerSupported, pickPhoneContacts } from "@/lib/contactPicker";
import { invalidateCircle, useImportHistory } from "@/lib/queries";

const FIELD_LABELS: Record<ImportField, string> = {
  phones: "Phone numbers", emails: "Email addresses", birthday: "Birthdays",
  organisation: "Organisation", job_title: "Job title", nickname: "Nickname",
};
const ALL_FIELDS = Object.keys(FIELD_LABELS) as ImportField[];
const MAX_BYTES = 2 * 1024 * 1024;

type Step = "choose" | "select" | "preview" | "done";
type Action = ImportCommitItem["action"];

const STATUS_TEXT: Record<ImportPreviewItem["status"], string> = {
  new: "New",
  duplicate: "Already in your Circle",
  possible_duplicate: "Possible match",
  already_in_import: "Repeated in this import",
};

function Steps({ step }: { step: Step }) {
  const steps: [Step, string][] = [["choose", "Choose"], ["select", "Select"], ["preview", "Review"], ["done", "Done"]];
  const at = steps.findIndex(([s]) => s === step);
  return (
    <ol className="flex flex-wrap gap-2 text-sm" aria-label="Import progress">
      {steps.map(([s, label], i) => (
        <li key={s} aria-current={i === at ? "step" : undefined}
          className={`rounded-full px-3 py-1 ${i === at ? "bg-metallic-crimson font-medium text-white" : i < at ? "bg-soft-blush text-deep-burgundy" : "text-muted-rose"}`}>
          {i + 1}. {label}
        </li>
      ))}
    </ol>
  );
}

function History() {
  const history = useImportHistory();
  if (!history.data?.length) return null;
  return (
    <section aria-labelledby="history-title" className="card p-6">
      <h2 id="history-title" className="font-display text-xl text-deep-burgundy">Recent imports</h2>
      <p className="mt-1 text-xs text-muted-rose">We keep a short record of each import (names and counts — not the phone numbers or emails).</p>
      <ul className="mt-3 divide-y divide-muted-rose/10 text-sm">
        {history.data.slice(0, 8).map((b) => (
          <li key={b.id} className="flex flex-wrap justify-between gap-2 py-2.5">
            <span>{SOURCE_LABELS[b.source]} · {new Date(b.created_at).toLocaleString()}</span>
            <span className="text-muted-rose">{b.imported_count} added · {b.duplicate_count} merged · {b.skipped_count} skipped</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ImportFlow() {
  const qc = useQueryClient();
  const params = useSearchParams();
  const [step, setStep] = useState<Step>("choose");
  const [source, setSource] = useState<ImportSource>("csv");
  const [candidates, setCandidates] = useState<ImportCandidate[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [actions, setActions] = useState<Record<number, Action>>({});
  const [fields, setFields] = useState<ImportField[]>(ALL_FIELDS);
  const [itemFields, setItemFields] = useState<Record<number, ImportField[]>>({});
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickerSupported, setPickerSupported] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const commitKey = useRef(newIdempotencyKey());
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => setPickerSupported(isContactPickerSupported()), []);
  const firstRender = useRef(true);
  useEffect(() => {
    // Move focus to the page heading on each step change so screen readers hear the new step.
    if (firstRender.current) { firstRender.current = false; return; }
    headingRef.current?.focus();
  }, [step]);

  const loadCandidates = (src: ImportSource, list: ImportCandidate[], warn: string[] = []) => {
    setSource(src);
    setCandidates(list);
    setWarnings(warn);
    setChosen(new Set(list.map((_, i) => i)));
    setFilter("");
    setStep("select");
  };

  const parse = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > MAX_BYTES) throw new Error("That file is larger than 2 MB. Split it into smaller files and import them one at a time.");
      const form = new FormData();
      form.append("file", file);
      return api.imports.parse(form);
    },
    onSuccess: (r) => {
      if (r.candidates.length === 0) setError("We couldn't find any contacts in that file.");
      else { setError(null); loadCandidates(r.source, r.candidates, r.warnings); }
    },
    onError: (e) => setError(e instanceof Error && !("code" in e) ? e.message : errorMessage(e)),
  });

  const pick = async () => {
    setError(null);
    try {
      const list = await pickPhoneContacts();
      if (list.length) loadCandidates("browser_contact_picker", list);
    } catch (e) {
      const name = (e as { name?: string }).name;
      setError(name === "SecurityError" || name === "NotAllowedError"
        ? "Your browser didn't allow access to your contacts. You can still create contacts by hand or upload a file."
        : "Your phone contacts couldn't be opened. You can still create contacts by hand or upload a file.");
    }
  };

  const previewMut = useMutation({
    mutationFn: () => api.imports.preview(source, [...chosen].sort((a, b) => a - b).map((i) => candidates[i])),
    onSuccess: (p) => {
      setPreview(p);
      setActions(Object.fromEntries(p.items.map((it) => [it.index, (
        it.status === "duplicate" ? "merge" : it.status === "already_in_import" ? "skip" : "create") as Action])));
      setItemFields({});
      commitKey.current = newIdempotencyKey();
      setError(null);
      setStep("preview");
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const commit = useMutation({
    mutationFn: () => {
      const items: ImportCommitItem[] = preview!.items.map((it) => {
        const action = actions[it.index];
        return {
          candidate: it.candidate,
          action,
          merge_into_id: action === "merge" ? it.match?.contact_id : null,
          fields: itemFields[it.index] ?? fields,
        };
      });
      return api.imports.commit(source, items, commitKey.current);
    },
    onSuccess: (s) => {
      setSummary(s);
      setStep("done");
      void invalidateCircle(qc);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return candidates.map((c, i) => ({ c, i })).filter(({ c }) => !f
      || [c.display_name, c.first_name, c.last_name, ...(c.emails ?? []), ...(c.phones ?? [])].some((v) => v?.toLowerCase().includes(f)));
  }, [candidates, filter]);
  const allVisibleChosen = visible.length > 0 && visible.every(({ i }) => chosen.has(i));

  const creating = preview ? preview.items.filter((it) => actions[it.index] === "create").length : 0;
  const overLimit = preview ? creating > preview.remaining : false;
  const nameOf = (c: ImportCandidate) => c.display_name || [c.first_name, c.last_name].filter(Boolean).join(" ") || c.emails?.[0] || c.phones?.[0] || "Unnamed";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/app/circle" className="text-sm text-metallic-crimson hover:underline">← My Circle</Link>
        <h1 ref={headingRef} tabIndex={-1} className="mt-2 font-display text-4xl text-deep-burgundy outline-none">Import contacts</h1>
        <p className="mt-1 text-charcoal/70">You choose exactly who comes in. Importing never sends anyone a message.</p>
        <div className="mt-4"><Steps step={step} /></div>
      </div>

      <FormError message={error} />

      {step === "choose" && (
        <>
          <div className={`grid gap-4 ${pickerSupported ? "md:grid-cols-2" : ""}`}>
            <section aria-labelledby="file-title"
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault(); setDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) parse.mutate(file);
              }}
              className={`card flex flex-col items-center p-8 text-center transition ${dragging ? "ring-2 ring-metallic-crimson" : ""}`}>
              <Icons.upload className="h-10 w-10 text-metallic-rose-gold" />
              <h2 id="file-title" className="mt-3 font-display text-2xl text-deep-burgundy">Upload a file</h2>
              <p className="mt-1 max-w-sm text-sm text-charcoal/70">
                A CSV or vCard (.vcf) exported from Google Contacts, Outlook, iCloud or your phone. Up to 2 MB.
              </p>
              <input ref={fileRef} type="file" accept=".csv,.vcf,.vcard,text/csv,text/vcard,text/x-vcard" className="sr-only" id="import-file"
                onChange={(e) => { const file = e.target.files?.[0]; if (file) parse.mutate(file); e.target.value = ""; }} />
              <button type="button" className="btn-primary mt-5" disabled={parse.isPending} onClick={() => fileRef.current?.click()}>
                {parse.isPending ? "Reading file…" : "Choose file"}
              </button>
              <p className="mt-3 text-xs text-muted-rose">or drop it here</p>
            </section>
            {pickerSupported && (
              <section aria-labelledby="picker-title" className={`card flex flex-col items-center p-8 text-center ${params.get("source") === "picker" ? "ring-2 ring-metallic-crimson/50" : ""}`}>
                <Icons.phone className="h-10 w-10 text-metallic-rose-gold" />
                <h2 id="picker-title" className="mt-3 font-display text-2xl text-deep-burgundy">Choose from phone contacts</h2>
                <p className="mt-1 max-w-sm text-sm text-charcoal/70">
                  Your phone opens its own contact list. Only the people you tick there are shared with LLUVIA — names, numbers and emails.
                </p>
                <button type="button" className="btn-primary mt-5" onClick={pick}>Open phone contacts</button>
              </section>
            )}
          </div>
          <p className="text-sm text-muted-rose">
            Signing in to Google Contacts directly isn&apos;t available yet. In the meantime, export your contacts from Google Contacts as a vCard and upload it above.
          </p>
          <History />
        </>
      )}

      {step === "select" && (
        <section aria-labelledby="select-title" className="card space-y-4 p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="select-title" className="font-display text-2xl text-deep-burgundy">Who should come in?</h2>
            <span className="text-sm text-muted-rose" role="status">{chosen.size} of {candidates.length} selected</span>
          </div>
          {warnings.length > 0 && (
            <details className="rounded-md bg-soft-blush/60 p-3 text-sm text-deep-burgundy">
              <summary className="cursor-pointer">{warnings.length} {warnings.length === 1 ? "note" : "notes"} about this file</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">{warnings.slice(0, 20).map((w, i) => <li key={i}>{w}</li>)}</ul>
            </details>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1">
              <Icons.search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-rose" />
              <label htmlFor="cand-search" className="sr-only">Search this list</label>
              <input id="cand-search" type="search" className="input-sm w-full pl-9" placeholder="Search this list" value={filter}
                onChange={(e) => setFilter(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm text-deep-burgundy">
              <input type="checkbox" className="h-4 w-4 accent-[#C9184A]" checked={allVisibleChosen}
                onChange={() => setChosen((s) => {
                  const n = new Set(s);
                  visible.forEach(({ i }) => (allVisibleChosen ? n.delete(i) : n.add(i)));
                  return n;
                })} />
              {filter ? "Select all matches" : "Select all"}
            </label>
          </div>
          <ul className="max-h-[50vh] divide-y divide-muted-rose/10 overflow-y-auto rounded-md border border-muted-rose/10">
            {visible.map(({ c, i }) => (
              <li key={i}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-soft-blush/30">
                  <input type="checkbox" className="h-4 w-4 accent-[#C9184A]" checked={chosen.has(i)}
                    onChange={() => setChosen((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; })} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-deep-burgundy">{nameOf(c)}</span>
                    <span className="block truncate text-xs text-muted-rose">
                      {[...(c.phones ?? []), ...(c.emails ?? [])].join(" · ") || "No phone or email"}
                      {c.birthday ? ` · Birthday ${formatPartialDate(c.birthday)}` : ""}
                    </span>
                  </span>
                </label>
              </li>
            ))}
            {visible.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-rose">No one matches “{filter}”.</li>}
          </ul>
          <div className="flex flex-wrap justify-between gap-3">
            <button type="button" className="btn-ghost" onClick={() => { setStep("choose"); setCandidates([]); }}>Start over</button>
            <button type="button" className="btn-primary" disabled={chosen.size === 0 || previewMut.isPending} onClick={() => previewMut.mutate()}>
              {previewMut.isPending ? "Checking for duplicates…" : `Review ${chosen.size} ${chosen.size === 1 ? "person" : "people"}`}
            </button>
          </div>
        </section>
      )}

      {step === "preview" && preview && (
        <>
          <section aria-labelledby="fields-title" className="card p-6">
            <h2 id="fields-title" className="font-display text-xl text-deep-burgundy">Details to bring in</h2>
            <p className="mt-1 text-sm text-muted-rose">Names always come in. For people already in your Circle, LLUVIA only adds what&apos;s missing — it never overwrites what you&apos;ve saved.</p>
            <fieldset className="mt-3">
              <legend className="sr-only">Details to bring in</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {ALL_FIELDS.map((f) => (
                  <label key={f} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" className="h-4 w-4 accent-[#C9184A]" checked={fields.includes(f)}
                      onChange={(e) => setFields((cur) => e.target.checked ? [...cur, f] : cur.filter((x) => x !== f))} />
                    {FIELD_LABELS[f]}
                  </label>
                ))}
              </div>
            </fieldset>
          </section>

          <section aria-labelledby="review-title" className="card p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="review-title" className="font-display text-2xl text-deep-burgundy">Review</h2>
              <p className={`text-sm ${overLimit ? "font-medium text-[#A30E19]" : "text-muted-rose"}`} role="status">
                Adding {creating} new · room for {preview.remaining} more on your plan ({preview.contacts_used}/{preview.contacts_limit} used)
              </p>
            </div>
            {overLimit && (
              <p role="alert" className="mt-3 rounded-md border border-[#C1121F]/30 bg-[#FFF1F2] px-4 py-3 text-sm text-[#A30E19]">
                That&apos;s {creating - preview.remaining} more than your plan allows. Skip some people or merge them into existing contacts — nothing is imported until it fits.{" "}
                <Link href="/app/settings#plan" className="underline">See plans</Link>
              </p>
            )}
            <ul className="mt-4 divide-y divide-muted-rose/10">
              {preview.items.map((it) => {
                const action = actions[it.index];
                const merged = action === "merge";
                const effective = itemFields[it.index] ?? fields;
                return (
                  <li key={it.index} className="py-3.5">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-deep-burgundy">{it.candidate.display_name}</p>
                        <p className="truncate text-xs text-muted-rose">
                          {[...it.candidate.phones, ...it.candidate.emails].join(" · ") || "No phone or email"}
                          {it.candidate.birthday ? ` · Birthday ${formatPartialDate(it.candidate.birthday)}` : ""}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className={it.status === "new" ? "chip" : it.status === "duplicate" ? "chip-strong" : "chip-muted"}>
                            {STATUS_TEXT[it.status]}
                          </span>
                          {it.match && (
                            <span className="text-xs text-charcoal/70">
                              {it.status === "possible_duplicate" ? "Might be" : "Matches"}{" "}
                              <Link href={`/app/circle/${it.match.contact_id}`} target="_blank" className="underline">{it.match.display_name}</Link>
                              {" "}({it.match.reasons.join(", ")})
                            </span>
                          )}
                          {it.unrecognised_phones.length > 0 && (
                            <span className="text-xs text-[#8A5A00]">Couldn&apos;t read: {it.unrecognised_phones.join(", ")} (kept as typed)</span>
                          )}
                        </div>
                      </div>
                      <label htmlFor={`act-${it.index}`} className="sr-only">What to do with {it.candidate.display_name}</label>
                      <select id={`act-${it.index}`} className="input-sm" value={action}
                        onChange={(e) => setActions((a) => ({ ...a, [it.index]: e.target.value as Action }))}>
                        <option value="create">Add as new</option>
                        {it.match && <option value="merge">Add details to {it.match.display_name}</option>}
                        <option value="skip">Skip</option>
                      </select>
                    </div>
                    {merged && (
                      it.new_fields.length === 0 ? (
                        <p className="mt-2 text-xs text-muted-rose">Nothing new to add — {it.match?.display_name} already has these details.</p>
                      ) : (
                        <fieldset className="mt-2 rounded-md bg-soft-blush/40 px-3 py-2">
                          <legend className="sr-only">Details to add to {it.match?.display_name}</legend>
                          <span className="mr-3 text-xs text-deep-burgundy">Will add:</span>
                          {it.new_fields.map((f) => (
                            <label key={f} className="mr-4 inline-flex items-center gap-1.5 text-xs">
                              <input type="checkbox" className="h-3.5 w-3.5 accent-[#C9184A]" checked={effective.includes(f)}
                                onChange={(e) => setItemFields((m) => ({
                                  ...m, [it.index]: e.target.checked ? [...effective, f] : effective.filter((x) => x !== f),
                                }))} />
                              {FIELD_LABELS[f]}
                            </label>
                          ))}
                        </fieldset>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-muted-rose/10 pt-5">
              <button type="button" className="btn-ghost" onClick={() => setStep("select")}>Back</button>
              <button type="button" className="btn-primary" disabled={overLimit || commit.isPending
                || preview.items.every((it) => actions[it.index] === "skip")} onClick={() => commit.mutate()}>
                {commit.isPending ? "Importing…" : "Confirm import"}
              </button>
            </div>
          </section>
        </>
      )}

      {step === "done" && summary && (
        <section aria-labelledby="done-title" className="card p-8 text-center">
          <Icons.check className="mx-auto h-10 w-10 text-metallic-crimson" />
          <h2 id="done-title" className="mt-3 font-display text-3xl text-deep-burgundy">Import complete</h2>
          <p className="mt-2 text-charcoal/80">
            {summary.created} added · {summary.merged} updated with new details · {summary.skipped} skipped
          </p>
          <p className="mt-1 text-sm text-muted-rose">No one was contacted.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link href="/app/circle" className="btn-primary">Go to My Circle</Link>
            <button type="button" className="btn-secondary" onClick={() => { setStep("choose"); setSummary(null); setPreview(null); setCandidates([]); }}>
              Import more
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

export default function ImportPage() {
  return (
    <Suspense fallback={null}>
      <ImportFlow />
    </Suspense>
  );
}
