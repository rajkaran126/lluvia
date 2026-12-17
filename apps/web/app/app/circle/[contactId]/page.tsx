"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, isVersionConflict } from "@lluvia/api-client";
import type { ContactDetail, ContactUpdate, Occasion } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { ContactForm, buildPayload, draftFromContact } from "@/components/circle/ContactForm";
import { OccasionEditor } from "@/components/circle/OccasionEditor";
import { ContactCelebrations } from "@/components/gifts/ContactCelebrations";
import { ContactMemories } from "@/components/memories/ContactMemories";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import {
  AI_FIELDS, KIND_LABELS, PREFERENCE_FIELDS, SOURCE_LABELS, errorMessage, initials, occasionLine, relationshipLabel, whenLabel,
} from "@/lib/circle";
import { invalidateCircle, queryKeys, useContact, useGroups } from "@/lib/queries";

function Card({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  const id = `card-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <section aria-labelledby={id} className="card p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="font-display text-xl text-deep-burgundy">{title}</h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Occasions({ contact }: { contact: ContactDetail }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Occasion | "new" | null>(null);
  const [deleting, setDeleting] = useState<Occasion | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.occasions.remove(id),
    onSuccess: () => { setDeleting(null); void invalidateCircle(qc); },
  });
  return (
    <Card title="Occasions" action={editing ? null : (
      <button type="button" className="btn-ghost px-3 py-1.5" onClick={() => setEditing("new")}><Icons.plus className="h-4 w-4" />Add</button>
    )}>
      <FormError message={errorMessage(remove.error)} />
      {editing === "new" && <OccasionEditor contactId={contact.id} onDone={() => setEditing(null)} />}
      {contact.occasions.length === 0 && editing !== "new" ? (
        <p className="text-sm text-muted-rose">No occasions yet. Add a birthday, anniversary or any day worth remembering.</p>
      ) : (
        <ul className="mt-2 divide-y divide-muted-rose/10">
          {contact.occasions.map((o) => editing !== "new" && editing?.id === o.id ? (
            <li key={o.id} className="py-3"><OccasionEditor occasion={o} contactId={contact.id} onDone={() => setEditing(null)} /></li>
          ) : (
            <li key={o.id} className="flex items-center gap-3 py-3">
              <Icons.cake className="h-5 w-5 flex-none text-metallic-crimson" />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-deep-burgundy">{o.title}</p>
                <p className="text-sm text-muted-rose">{occasionLine(o)}{o.notes ? ` · ${o.notes}` : ""}</p>
              </div>
              <span className="whitespace-nowrap text-sm text-charcoal/70">{whenLabel(o.days_until)}</span>
              <button type="button" className="rounded p-1.5 text-muted-rose hover:text-deep-burgundy" aria-label={`Edit ${o.title}`}
                onClick={() => setEditing(o)}><Icons.pen className="h-4 w-4" /></button>
              <button type="button" className="rounded p-1.5 text-muted-rose hover:text-[#A30E19]" aria-label={`Delete ${o.title}`}
                onClick={() => setDeleting(o)}><Icons.trash className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog open={Boolean(deleting)} danger busy={remove.isPending} title={`Delete “${deleting?.title}”?`}
        body="It will disappear from your calendar." confirmLabel="Delete occasion"
        onCancel={() => setDeleting(null)} onConfirm={() => deleting && remove.mutate(deleting.id)} />
    </Card>
  );
}

function ContactProfile() {
  const { contactId } = useParams<{ contactId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const contact = useContact(contactId);
  const groups = useGroups();
  const [editing, setEditing] = useState(false);
  const [conflict, setConflict] = useState(false);
  // The version the edit form was opened from. Background refreshes must not move it, or a save
  // could silently overwrite a change made on another device (spec §9/§10).
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  // What the form showed when editing began: only fields that differ from it are sent, so a change
  // made elsewhere to a field this person didn't touch is never overwritten.
  const [baseFields, setBaseFields] = useState<Record<string, unknown>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);

  const update = useMutation({
    mutationFn: ({ patch, version }: { patch: Omit<ContactUpdate, "version">; version: number }) =>
      api.contacts.update(contactId, { ...patch, version }),
    onSuccess: (c) => {
      qc.setQueryData(queryKeys.contact(contactId), c);
      setEditing(false);
      setConflict(false);
      void invalidateCircle(qc);
    },
    onError: (err) => {
      if (isVersionConflict(err)) {
        // Keep the person's edits on screen; load the newer copy so a deliberate re-save applies on top of it.
        const current = err.details.current as ContactDetail;
        qc.setQueryData(queryKeys.contact(contactId), current);
        setBaseVersion(current.version);
        setConflict(true);
      }
    },
  });
  const remove = useMutation({
    mutationFn: () => api.contacts.remove(contactId),
    onSuccess: () => {
      qc.removeQueries({ queryKey: queryKeys.contact(contactId) });
      void invalidateCircle(qc);
      router.push("/app/circle");
    },
  });

  if (contact.isLoading) return <div className="mx-auto h-72 max-w-5xl animate-pulse rounded-xl bg-soft-blush/50" />;
  if (contact.isError || !contact.data) {
    const missing = contact.error instanceof ApiError && contact.error.status === 404;
    return (
      <div className="card mx-auto max-w-lg p-10 text-center">
        <h1 className="font-display text-3xl text-deep-burgundy">{missing ? "This person isn't in your Circle" : "We couldn't load this person"}</h1>
        <p className="mt-2 text-charcoal/70">{missing ? "They may have been deleted or merged on another device." : errorMessage(contact.error)}</p>
        <Link href="/app/circle" className="btn-secondary mt-6">Back to My Circle</Link>
      </div>
    );
  }
  const c = contact.data;
  const groupNames = (groups.data ?? []).filter((g) => c.group_ids.includes(g.id));
  const prefs = PREFERENCE_FIELDS.filter((p) => c.preferences[p.key].length > 0);
  // One-field actions (favourite, archive) act on the copy currently on screen.
  const quick = (patch: Omit<ContactUpdate, "version">) => update.mutate({ patch, version: c.version });
  const startEditing = () => {
    update.reset();
    setConflict(false);
    setBaseVersion(c.version);
    setBaseFields((buildPayload(draftFromContact(c), false).payload ?? {}) as Record<string, unknown>);
    setEditing(true);
  };
  const changedOnly = (p: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(p).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(baseFields[k])));

  if (editing) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <button type="button" className="text-sm text-metallic-crimson hover:underline" onClick={() => setEditing(false)}>← {c.display_name}</button>
          <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Edit contact</h1>
          <p className="mt-1 text-sm text-muted-rose">Birthdays and other occasions are edited on the profile page.</p>
        </div>
        {conflict && (
          <p role="alert" className="rounded-md border border-metallic-rose-gold/50 bg-soft-blush px-4 py-3 text-sm text-deep-burgundy">
            Someone (perhaps you, on another device) changed {c.display_name} while you were editing. Your edits are still below.
            Save again to apply just the details you changed on top of the latest version, or cancel to keep the other change.
          </p>
        )}
        <ContactForm initial={draftFromContact(c)} groups={groups.data ?? []} withDates={false} submitLabel="Save changes"
          submitting={update.isPending} serverError={conflict ? null : errorMessage(update.error)}
          onSubmit={(p) => {
            const patch = changedOnly(p as Record<string, unknown>);
            if (Object.keys(patch).length === 0) { setEditing(false); return; }
            update.mutate({ patch: patch as Omit<ContactUpdate, "version">, version: baseVersion ?? c.version });
          }}
          onCancel={() => { setEditing(false); setConflict(false); update.reset(); }} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/app/circle" className="text-sm text-metallic-crimson hover:underline">← My Circle</Link>
      {search.get("created") && (
        <p role="status" className="rounded-md border border-[#2D6A4F]/25 bg-[#F0FAF4] px-4 py-3 text-sm text-[#1E4D38]">
          {c.display_name} has been added to your Circle. Nothing was sent to them.
        </p>
      )}
      {c.archived && (
        <p className="rounded-md border border-muted-rose/25 bg-white px-4 py-3 text-sm text-charcoal/80">
          {c.display_name} is archived — hidden from your Circle and calendar, but nothing is lost.
        </p>
      )}
      <header className="card flex flex-wrap items-center gap-5 p-6">
        <span aria-hidden="true" className="flex h-20 w-20 flex-none items-center justify-center rounded-full bg-gradient-rose-pink font-display text-3xl text-white">
          {initials(c.display_name)}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-4xl text-deep-burgundy">{c.display_name}</h1>
          <p className="mt-1 text-charcoal/70">
            {relationshipLabel(c)}{c.nickname ? ` · “${c.nickname}”` : ""}
            {c.job_title || c.organisation ? ` · ${[c.job_title, c.organisation].filter(Boolean).join(", ")}` : ""}
          </p>
          {groupNames.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Groups">
              {groupNames.map((g) => <li key={g.id} className="chip">{g.name}</li>)}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={c.is_favourite} className="btn-ghost border border-muted-rose/20"
            onClick={() => quick({ is_favourite: !c.is_favourite })} disabled={update.isPending}>
            <Icons.star className={`h-4 w-4 ${c.is_favourite ? "fill-metallic-crimson text-metallic-crimson" : ""}`} />
            {c.is_favourite ? "Favourite" : "Add to favourites"}
          </button>
          <button type="button" className="btn-primary px-5 py-2.5 text-sm" onClick={startEditing}>
            <Icons.pen className="h-4 w-4" />Edit
          </button>
        </div>
      </header>
      <FormError message={update.error ? (isVersionConflict(update.error) ? "That change clashed with an edit from another device. We've loaded the latest copy — please try again." : errorMessage(update.error)) : null} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Occasions contact={c} />
          <ContactMemories contact={c} />
          <ContactCelebrations contact={c} />
          <Card title="What they love">
            {prefs.length === 0 ? (
              <p className="text-sm text-muted-rose">Nothing noted yet. Add interests, favourite foods or gift ideas from <button type="button" className="text-metallic-crimson underline" onClick={startEditing}>Edit</button>.</p>
            ) : (
              <dl className="grid gap-4 sm:grid-cols-2">
                {prefs.map((p) => (
                  <div key={p.key}>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-muted-rose">{p.label}</dt>
                    <dd className="mt-1 flex flex-wrap gap-1.5">{c.preferences[p.key].map((v) => <span key={v} className="chip">{v}</span>)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Card>
          <Card title="Private notes">
            {c.notes ? <p className="whitespace-pre-wrap text-sm text-charcoal/85">{c.notes}</p> : <p className="text-sm text-muted-rose">No notes.</p>}
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="Contact details">
            {c.phones.length === 0 && c.emails.length === 0 ? (
              <p className="text-sm text-muted-rose">No phone or email saved.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {c.phones.map((p) => <li key={p} className="flex items-center gap-2"><Icons.phone className="h-4 w-4 text-muted-rose" /><span className="sr-only">Phone:</span>{p}</li>)}
                {c.emails.map((e) => <li key={e} className="flex items-center gap-2"><Icons.mail className="h-4 w-4 text-muted-rose" /><span className="sr-only">Email:</span><span className="truncate">{e}</span></li>)}
              </ul>
            )}
            <p className="mt-4 text-xs text-muted-rose">Saving someone here never contacts them.</p>
          </Card>
          <Card title="AI permissions">
            <p className="text-sm text-charcoal/80">
              {!c.ai_context_allowed
                ? "AI greetings and Muse may not use anything you've saved about this person."
                : c.preferences.ai_allowed_fields.length === 0
                  ? "AI may use their memories that have AI allowed, but none of their profile details."
                  : `AI may use: ${AI_FIELDS.filter((a) => c.preferences.ai_allowed_fields.includes(a.key)).map((a) => a.label.toLowerCase()).join(", ")}, and their memories that have AI allowed.`}
            </p>
            <p className="mt-2 text-xs text-muted-rose">Change this from Edit. Your diary is never used here.</p>
          </Card>
          <Card title="Where this came from">
            <ul className="flex flex-wrap gap-1.5">{c.sources.map((s) => <li key={s} className="chip-muted">{SOURCE_LABELS[s]}</li>)}</ul>
            <p className="mt-3 text-xs text-muted-rose">Added {new Date(c.created_at).toLocaleDateString()} · updated {new Date(c.updated_at).toLocaleDateString()}</p>
          </Card>
          <Card title="Manage">
            <div className="flex flex-col gap-2">
              <button type="button" className="btn-ghost justify-start border border-muted-rose/20" disabled={update.isPending}
                onClick={() => quick({ archived: !c.archived })}>
                <Icons.archive className="h-4 w-4" />{c.archived ? "Restore from archive" : "Archive"}
              </button>
              <Link href="/app/circle/duplicates" className="btn-ghost justify-start border border-muted-rose/20">
                <Icons.merge className="h-4 w-4" />Find duplicates
              </Link>
              <button type="button" className="btn-danger justify-start" onClick={() => setConfirmDelete(true)}>
                <Icons.trash className="h-4 w-4" />Delete {c.first_name || c.display_name}
              </button>
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog open={confirmDelete} danger busy={remove.isPending} title={`Delete ${c.display_name}?`}
        body={<>Their occasions go too. This can&apos;t be undone in the app, and their details are permanently erased within 30 days.{" "}
          {remove.error ? <span className="mt-2 block text-[#A30E19]">{errorMessage(remove.error)}</span> : null}</>}
        confirmLabel="Delete" onCancel={() => setConfirmDelete(false)} onConfirm={() => remove.mutate()} />
    </div>
  );
}

export default function ContactProfilePage() {
  return (
    <Suspense fallback={<div className="mx-auto h-72 max-w-5xl animate-pulse rounded-xl bg-soft-blush/50" />}>
      <ContactProfile />
    </Suspense>
  );
}
