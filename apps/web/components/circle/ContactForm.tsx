"use client";

import { useId, useState } from "react";
import type {
  AiField, ContactCreate, ContactDetail, ContactFields, ContactGroup, PartialDate, PreferenceField, RelationshipType,
} from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import {
  PartialDateInput, draftFromPartial, emptyDate, partialFromDraft, type PartialDateDraft,
} from "@/components/circle/PartialDateInput";
import { AI_FIELDS, PREFERENCE_FIELDS, RELATIONSHIPS, parseTags } from "@/lib/circle";

export interface ContactDraft {
  first_name: string;
  last_name: string;
  nickname: string;
  relationship_type: RelationshipType;
  relationship_label: string;
  phones: string[];
  emails: string[];
  organisation: string;
  job_title: string;
  notes: string;
  is_favourite: boolean;
  ai_context_allowed: boolean;
  preferences: Record<PreferenceField, string>;
  ai_allowed_fields: AiField[];
  group_ids: string[];
  birthday: PartialDateDraft;
  anniversary: PartialDateDraft;
}

const emptyPrefs = Object.fromEntries(PREFERENCE_FIELDS.map((f) => [f.key, ""])) as Record<PreferenceField, string>;

export const emptyDraft = (): ContactDraft => ({
  first_name: "", last_name: "", nickname: "", relationship_type: "friend", relationship_label: "",
  phones: [""], emails: [""], organisation: "", job_title: "", notes: "", is_favourite: false,
  ai_context_allowed: true, preferences: { ...emptyPrefs }, ai_allowed_fields: [], group_ids: [],
  birthday: emptyDate, anniversary: emptyDate,
});

export function draftFromContact(c: ContactDetail): ContactDraft {
  const birthday = c.occasions.find((o) => o.kind === "birthday");
  const anniversary = c.occasions.find((o) => o.kind === "anniversary");
  return {
    first_name: c.first_name, last_name: c.last_name, nickname: c.nickname ?? "",
    relationship_type: c.relationship_type, relationship_label: c.relationship_label ?? "",
    phones: c.phones.length ? [...c.phones] : [""], emails: c.emails.length ? [...c.emails] : [""],
    organisation: c.organisation ?? "", job_title: c.job_title ?? "", notes: c.notes ?? "",
    is_favourite: c.is_favourite, ai_context_allowed: c.ai_context_allowed,
    preferences: Object.fromEntries(PREFERENCE_FIELDS.map((f) => [f.key, c.preferences[f.key].join(", ")])) as Record<PreferenceField, string>,
    ai_allowed_fields: [...c.preferences.ai_allowed_fields],
    group_ids: [...c.group_ids],
    birthday: draftFromPartial(birthday), anniversary: draftFromPartial(anniversary),
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Errors = Partial<Record<"name" | "emails" | "phones" | "birthday" | "anniversary" | "relationship_label", string>>;

/** Validates the draft and builds the API payload (dates are only included when `withDates`). */
export function buildPayload(d: ContactDraft, withDates: boolean): { payload?: ContactCreate; errors: Errors } {
  const errors: Errors = {};
  if (!d.first_name.trim() && !d.last_name.trim()) errors.name = "Add at least a first or last name.";
  const emails = d.emails.map((e) => e.trim()).filter(Boolean);
  if (emails.some((e) => !EMAIL_RE.test(e))) errors.emails = "Check the email address — it doesn't look complete.";
  const phones = d.phones.map((p) => p.trim()).filter(Boolean);
  if (phones.some((p) => !/\d/.test(p))) errors.phones = "A phone number needs digits.";  if (d.relationship_type === "custom" && !d.relationship_label.trim()) errors.relationship_label = "Describe the relationship.";
  let birthday: PartialDate | null = null, anniversary: PartialDate | null = null;
  if (withDates) {
    const b = partialFromDraft(d.birthday), a = partialFromDraft(d.anniversary);
    if (b === "invalid") errors.birthday = "Choose a day and month that exist (the year is optional)."; else birthday = b;
    if (a === "invalid") errors.anniversary = "Choose a day and month that exist (the year is optional)."; else anniversary = a;
  }
  if (Object.keys(errors).length) return { errors };
  const text = (v: string) => v.trim() || null;
  const fields: ContactFields = {
    first_name: d.first_name.trim(), last_name: d.last_name.trim(), nickname: text(d.nickname),
    relationship_type: d.relationship_type,
    relationship_label: d.relationship_type === "custom" ? text(d.relationship_label) : null,
    phones, emails, organisation: text(d.organisation), job_title: text(d.job_title), notes: text(d.notes),
    is_favourite: d.is_favourite, ai_context_allowed: d.ai_context_allowed, group_ids: d.group_ids,
    preferences: {
      ...(Object.fromEntries(PREFERENCE_FIELDS.map((f) => [f.key, parseTags(d.preferences[f.key])])) as Record<PreferenceField, string[]>),
      ai_allowed_fields: d.ai_context_allowed ? d.ai_allowed_fields : [],
    },
  };
  return { payload: withDates ? { ...fields, birthday, anniversary } : fields, errors };
}

function ListInput({ id, label, values, onChange, type, placeholder, error, addLabel }: {
  id: string; label: string; values: string[]; onChange: (v: string[]) => void; type: "tel" | "email";
  placeholder: string; error?: string; addLabel: string;
}) {
  return (
    <fieldset aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="label">{label}</legend>
      <div className="space-y-2">
        {values.map((v, i) => (
          <div key={i} className="flex gap-2">
            <label htmlFor={`${id}-${i}`} className="sr-only">{label} {i + 1}</label>
            <input id={`${id}-${i}`} type={type} className="input-sm flex-1" value={v} placeholder={placeholder}
              autoComplete="off" aria-invalid={Boolean(error)}
              onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))} />
            {values.length > 1 && (
              <button type="button" className="btn-ghost px-2" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}
                onClick={() => onChange(values.filter((_, j) => j !== i))}>
                <Icons.close className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
      {values.length < 10 && (
        <button type="button" className="mt-2 text-sm font-medium text-metallic-crimson hover:underline"
          onClick={() => onChange([...values, ""])}>
          + {addLabel}
        </button>
      )}
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-[#A30E19]">{error}</p>}
    </fieldset>
  );
}

function Section({ title, description, children, defaultOpen = true }: {
  title: string; description?: string; children: React.ReactNode; defaultOpen?: boolean;
}) {
  return (
    <details open={defaultOpen} className="card group p-6">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
        <span>
          <span className="font-display text-xl text-deep-burgundy">{title}</span>
          {description && <span className="mt-0.5 block text-sm text-muted-rose">{description}</span>}
        </span>
        <Icons.expand className="h-4 w-4 flex-none text-muted-rose transition group-open:rotate-90" />
      </summary>
      <div className="mt-5 space-y-5">{children}</div>
    </details>
  );
}

export function ContactForm({ initial, groups, withDates, submitting, serverError, submitLabel, onSubmit, onCancel }: {
  initial: ContactDraft;
  groups: ContactGroup[];
  /** Birthday / anniversary inputs are shown on create; existing contacts manage occasions separately. */
  withDates: boolean;
  submitting: boolean;
  serverError: string | null;
  submitLabel: string;
  onSubmit: (payload: ContactCreate) => void;
  onCancel: () => void;
}) {
  const uid = useId();
  const [d, setD] = useState<ContactDraft>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const set = <K extends keyof ContactDraft>(k: K, v: ContactDraft[K]) => setD((p) => ({ ...p, [k]: v }));
  const f = (name: string) => `${uid}-${name}`;

  return (
    <form noValidate className="space-y-5" onSubmit={(e) => {
      e.preventDefault();
      const { payload, errors: errs } = buildPayload(d, withDates);
      setErrors(errs);
      if (payload) onSubmit(payload);
      else {
        const focusIds: Record<keyof Errors, string> = {
          name: "first", emails: "emails-0", phones: "phones-0", birthday: "birthday-day",
          anniversary: "anniversary-day", relationship_label: "relationship_label",
        };
        const order: (keyof Errors)[] = ["name", "relationship_label", "phones", "emails", "birthday", "anniversary"];
        const first = order.find((k) => errs[k])!;
        document.getElementById(f(focusIds[first]))?.focus();
      }
    }}>
      {Object.keys(errors).length > 0 && (
        <FormError message="A few details need attention before saving." />
      )}
      <FormError message={serverError} />

      <Section title="The basics">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={f("first")} className="label">First name</label>
            <input id={f("first")} className="input" value={d.first_name} autoComplete="off" maxLength={120}
              aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? f("name-error") : undefined}
              onChange={(e) => set("first_name", e.target.value)} />
          </div>
          <div>
            <label htmlFor={f("last")} className="label">Last name</label>
            <input id={f("last")} className="input" value={d.last_name} autoComplete="off" maxLength={120}
              onChange={(e) => set("last_name", e.target.value)} />
          </div>
        </div>
        {errors.name && <p id={f("name-error")} className="-mt-3 text-sm text-[#A30E19]">{errors.name}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={f("nickname")} className="label">Nickname <span className="font-normal text-muted-rose">(optional)</span></label>
            <input id={f("nickname")} className="input" value={d.nickname} maxLength={200}
              onChange={(e) => set("nickname", e.target.value)} />
          </div>
          <div>
            <label htmlFor={f("relationship")} className="label">Relationship</label>
            <select id={f("relationship")} className="input" value={d.relationship_type}
              onChange={(e) => set("relationship_type", e.target.value as RelationshipType)}>
              {RELATIONSHIPS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
        </div>
        {d.relationship_type === "custom" && (
          <div>
            <label htmlFor={f("relationship_label")} className="label">Describe the relationship</label>
            <input id={f("relationship_label")} className="input" value={d.relationship_label} maxLength={60}
              placeholder="e.g. Neighbour, Godmother" aria-invalid={Boolean(errors.relationship_label)}
              onChange={(e) => set("relationship_label", e.target.value)} />
            {errors.relationship_label && <p className="mt-1 text-sm text-[#A30E19]">{errors.relationship_label}</p>}
          </div>
        )}
        <label className="flex items-center gap-3 text-sm text-deep-burgundy">
          <input type="checkbox" className="h-4 w-4 accent-[#C9184A]" checked={d.is_favourite}
            onChange={(e) => set("is_favourite", e.target.checked)} />
          Mark as a favourite
        </label>
      </Section>

      <Section title="Ways to reach them" description="Phone numbers are stored in international format so duplicates can be spotted.">
        <div className="grid gap-5 sm:grid-cols-2">
          <ListInput id={f("phones")} label="Phone" values={d.phones} onChange={(v) => set("phones", v)} type="tel"
            placeholder="+91 98000 00000" error={errors.phones} addLabel="Add another phone" />
          <ListInput id={f("emails")} label="Email" values={d.emails} onChange={(v) => set("emails", v)} type="email"
            placeholder="name@example.com" error={errors.emails} addLabel="Add another email" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={f("organisation")} className="label">Organisation <span className="font-normal text-muted-rose">(optional)</span></label>
            <input id={f("organisation")} className="input" value={d.organisation} maxLength={200}
              onChange={(e) => set("organisation", e.target.value)} />
          </div>
          <div>
            <label htmlFor={f("job")} className="label">Job title <span className="font-normal text-muted-rose">(optional)</span></label>
            <input id={f("job")} className="input" value={d.job_title} maxLength={200}
              onChange={(e) => set("job_title", e.target.value)} />
          </div>
        </div>
      </Section>

      {withDates && (
        <Section title="Special days" description="Leave the year blank if you don't know it — LLUVIA will still remind you.">
          <div className="grid gap-5 sm:grid-cols-2">
            <PartialDateInput id={f("birthday")} label="Birthday" value={d.birthday}
              onChange={(v) => set("birthday", v)} error={errors.birthday} />
            <PartialDateInput id={f("anniversary")} label="Anniversary" value={d.anniversary}
              onChange={(v) => set("anniversary", v)} error={errors.anniversary} />
          </div>
        </Section>
      )}

      {groups.length > 0 && (
        <Section title="Groups" defaultOpen={d.group_ids.length > 0}>
          <fieldset>
            <legend className="sr-only">Groups</legend>
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => {
                const on = d.group_ids.includes(g.id);
                return (
                  <label key={g.id} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm transition focus-within:ring-2 focus-within:ring-metallic-crimson/30 ${on ? "border-metallic-crimson bg-soft-blush font-medium text-deep-burgundy" : "border-muted-rose/25 text-charcoal/80"}`}>
                    <input type="checkbox" className="sr-only" checked={on}
                      onChange={() => set("group_ids", on ? d.group_ids.filter((x) => x !== g.id) : [...d.group_ids, g.id])} />
                    {g.name}
                  </label>
                );
              })}
            </div>
          </fieldset>
        </Section>
      )}

      <Section title="What they love" description="Separate several with commas." defaultOpen={false}>
        <div className="grid gap-4 sm:grid-cols-2">
          {PREFERENCE_FIELDS.map((p) => (
            <div key={p.key}>
              <label htmlFor={f(p.key)} className="label">{p.label}</label>
              <input id={f(p.key)} className="input-sm w-full" value={d.preferences[p.key]} placeholder={p.hint}
                onChange={(e) => set("preferences", { ...d.preferences, [p.key]: e.target.value })} />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Private notes" defaultOpen={Boolean(d.notes)}>
        <div>
          <label htmlFor={f("notes")} className="label">Notes only you can see</label>
          <textarea id={f("notes")} className="input min-h-[110px]" value={d.notes} maxLength={5000}
            onChange={(e) => set("notes", e.target.value)} />
        </div>
      </Section>

      <Section title="AI permissions" defaultOpen={false}
        description="What AI greetings and Muse may use about this person. Turning this off covers their memories too.">
        <label className="flex items-start gap-3 text-sm text-deep-burgundy">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#C9184A]" checked={d.ai_context_allowed}
            onChange={(e) => set("ai_context_allowed", e.target.checked)} />
          <span>AI may use what I&apos;ve saved about this person: their memories with AI allowed, and the details I tick below</span>
        </label>
        <fieldset disabled={!d.ai_context_allowed} className="disabled:opacity-50">
          <legend className="sr-only">Details AI may use</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {AI_FIELDS.map((a) => (
              <label key={a.key} className="flex items-center gap-3 text-sm text-charcoal/85">
                <input type="checkbox" className="h-4 w-4 accent-[#C9184A]" checked={d.ai_allowed_fields.includes(a.key)}
                  onChange={(e) => set("ai_allowed_fields", e.target.checked
                    ? [...d.ai_allowed_fields, a.key] : d.ai_allowed_fields.filter((x) => x !== a.key))} />
                {a.label}
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      <div className="sticky bottom-20 z-10 flex flex-wrap items-center justify-end gap-3 rounded-full bg-white/90 p-2 shadow-soft backdrop-blur md:bottom-4">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn-primary" disabled={submitting}>
          {submitting ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
