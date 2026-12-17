"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { GenerateOut, GreetingOccasion } from "@lluvia/contracts";
import { DEFAULT_GREETING_OPTIONS, GREETING_LANGUAGES } from "@lluvia/contracts";
import { newIdempotencyKey } from "@lluvia/api-client";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import {
  AIAvailabilityNote, AIUsageMeter, ContextUsedNote, DevNotice, GreetingControls, type GreetingSettings,
} from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { AI_FIELDS, errorMessage } from "@/lib/circle";
import { invalidateWishes, queryKeys, useAIStatus, useContact, useContacts, usePreferences, useProfile } from "@/lib/queries";
import { greetingOccasionFor, isPlanError } from "@/lib/wishes";

const CONTEXT_FIELDS = ["interests", "hobbies", "favourite_colours", "favourite_foods", "nickname", "notes"];

function Composer() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const profile = useProfile();
  const ai = useAIStatus();
  const prefs = usePreferences();
  const contacts = useContacts({ sort: "name", limit: 200 });

  const [contactId, setContactId] = useState<string>(params.get("contact") ?? "");
  const [occasionId, setOccasionId] = useState<string>(params.get("occasion") ?? "");
  const [recipientName, setRecipientName] = useState("");
  const [notes, setNotes] = useState("");
  const [settings, setSettings] = useState<GreetingSettings>({
    occasion: (params.get("type") as GreetingOccasion) || "birthday", custom_occasion: "", language: "en",
    tone: "heartfelt", length: "medium", options: { ...DEFAULT_GREETING_OPTIONS },
  });
  const [result, setResult] = useState<GenerateOut | null>(null);
  const contact = useContact(contactId || null);
  const languageSet = useRef(false);

  // Default the language to the account's language once.
  useEffect(() => {
    if (!languageSet.current && profile.data) {
      languageSet.current = true;
      const lang = profile.data.preferred_language;
      if (GREETING_LANGUAGES.some((l) => l.code === lang)) setSettings((s) => ({ ...s, language: lang }));
    }
  }, [profile.data]);

  // Picking one of the person's occasions sets the occasion type.
  useEffect(() => {
    const occ = contact.data?.occasions.find((o) => o.id === occasionId);
    if (occ) {
      setSettings((s) => ({ ...s, occasion: greetingOccasionFor(occ.kind),
        custom_occasion: occ.kind === "custom" ? occ.title.slice(0, 60) : s.custom_occasion }));
    }
  }, [occasionId, contact.data]);

  const sharedFields = useMemo(() => {
    const c = contact.data;
    if (!c || !c.ai_context_allowed) return [];
    return AI_FIELDS.filter((f) => CONTEXT_FIELDS.includes(f.key) && c.preferences.ai_allowed_fields.includes(f.key));
  }, [contact.data]);

  const base = () => ({
    contact_id: contactId || null,
    occasion_id: occasionId || null,
    occasion: settings.occasion,
    custom_occasion: settings.occasion === "custom" ? settings.custom_occasion.trim() || null : null,
    language: settings.language,
    tone: settings.tone,
    length: settings.length,
    options: settings.options,
    recipient_name: recipientName.trim() || null,
  });

  const keyRef = useRef<string | null>(null);
  const generate = useMutation({
    mutationFn: () => {
      keyRef.current ??= newIdempotencyKey();
      return api.greetings.generate({ ...base(), notes: notes.trim() || null, count: 3 }, keyRef.current);
    },
    onSuccess: (out) => {
      keyRef.current = null;
      setResult(out);
      qc.setQueryData(queryKeys.aiStatus, (s: unknown) => (s ? { ...(s as object), usage: out.usage } : s));
      void invalidateWishes(qc);
    },
    onError: (err) => {
      // A definite answer from the server ends this attempt; a network failure keeps the key for a safe retry.
      if ((err as { status?: number }).status) keyRef.current = null;
    },
  });

  const writeMyself = useMutation({
    mutationFn: () => api.greetings.create({ ...base(), body: "" }),
    onSuccess: (g) => { void invalidateWishes(qc); router.push(`/app/wishes/${g.id}`); },
  });

  const choose = useMutation({
    mutationFn: async (versionId: string) => {
      if (!result) return;
      if (versionId !== result.variations[0]?.id) await api.greetings.restore(result.greeting.id, versionId);
    },
    onSuccess: () => { void invalidateWishes(qc); router.push(`/app/wishes/${result!.greeting.id}`); },
  });

  const aiReady = ai.data?.available ?? false;
  const outOfAllowance = ai.data ? ai.data.usage.used >= ai.data.usage.limit : false;
  const err = generate.error ?? writeMyself.error ?? choose.error;

  return (
    <div className="mx-auto max-w-4xl">
      <Link href="/app/wishes" className="btn-ghost -ml-4 mb-2"><Icons.arrowRight className="h-4 w-4 rotate-180" />Wishes</Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">New greeting</p>
          <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Say it beautifully</h1>
          <p className="mt-2 text-charcoal/75">Everything stays editable — nothing is sent until you choose to.</p>
        </div>
        {ai.data && <AIUsageMeter usage={ai.data.usage} />}
      </div>

      <div className="mt-6"><AIAvailabilityNote status={ai.data} /></div>

      {!result ? (
        <form className="card mt-6 space-y-6 p-6 md:p-8" noValidate onSubmit={(e) => { e.preventDefault(); generate.mutate(); }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="contact" className="label">Who is it for?</label>
              <select id="contact" className="input" value={contactId}
                onChange={(e) => { setContactId(e.target.value); setOccasionId(""); }}>
                <option value="">Someone not in My Circle</option>
                {contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
              </select>
            </div>
            {contactId ? (
              <div>
                <label htmlFor="occasion-link" className="label">Their occasion <span className="font-normal text-muted-rose">(optional)</span></label>
                <select id="occasion-link" className="input" value={occasionId} onChange={(e) => setOccasionId(e.target.value)}
                  disabled={!contact.data}>
                  <option value="">Not linked to an occasion</option>
                  {contact.data?.occasions.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
                </select>
              </div>
            ) : (
              <div>
                <label htmlFor="recipient" className="label">Their name <span className="font-normal text-muted-rose">(optional)</span></label>
                <input id="recipient" className="input" maxLength={120} value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)} placeholder="e.g. Ananya" />
              </div>
            )}
          </div>

          <GreetingControls value={settings} onChange={setSettings} idPrefix="new" />

          {contactId && (
            <div className="rounded-lg border border-muted-rose/15 bg-white/70 p-4">
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-1 h-4 w-4 accent-[#C9184A]" aria-labelledby="use-details" aria-describedby="use-details-hint"
                  checked={settings.options.use_contact_details}
                  disabled={!contact.data?.ai_context_allowed}
                  onChange={(e) => setSettings({ ...settings, options: { ...settings.options, use_contact_details: e.target.checked } })} />
                <span>
                  <span id="use-details" className="font-medium text-deep-burgundy">Use what I&apos;ve saved about them</span>
                  <span id="use-details-hint" className="mt-0.5 block text-sm text-muted-rose">
                    {!contact.data ? "Loading…"
                      : !contact.data.ai_context_allowed
                        ? "Off for this person. Turn on AI permissions on their page in My Circle to use what you've saved."
                        : `Sends only ${sharedFields.length ? `${sharedFields.map((f) => f.label.toLowerCase()).join(", ")} and ` : ""}their memories that allow AI${prefs.data && !prefs.data.memory_ai_enabled ? " (memory AI is off in Settings, so none)" : ""}. Your diary is never used.`}
                  </span>
                </span>
              </label>
            </div>
          )}

          <div>
            <label htmlFor="notes" className="label">Anything to mention? <span className="font-normal text-muted-rose">(optional)</span></label>
            <textarea id="notes" className="input min-h-[84px]" maxLength={300} value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Our trip to Goa last spring, her new job" aria-describedby="notes-hint" />
            <p id="notes-hint" className="mt-1 text-xs text-muted-rose">
              Sent to the AI provider only to write this greeting. {notes.length}/300
            </p>
          </div>

          <FormError message={errorMessage(err)} />
          {isPlanError(generate.error) && (
            <p className="text-sm"><Link href="/app/settings#plan" className="font-medium text-metallic-crimson underline">See plans</Link></p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="btn-primary" disabled={!aiReady || outOfAllowance || generate.isPending}
              aria-describedby={!aiReady ? "ai-off" : undefined}>
              <Icons.sparkle className="h-4 w-4" />
              {generate.isPending ? "Writing three versions…" : "Write with AI"}
            </button>
            <button type="button" className="btn-secondary" disabled={writeMyself.isPending} onClick={() => writeMyself.mutate()}>
              <Icons.pen className="h-4 w-4" />Write it myself
            </button>
            <Link href="/app/wishes?tab=templates" className="btn-ghost">Start from a template</Link>
            {!aiReady && ai.data && <span id="ai-off" className="text-sm text-muted-rose">AI writing isn&apos;t available here.</span>}
          </div>
        </form>
      ) : (
        <section aria-labelledby="variations-title" className="mt-6 space-y-4">
          <h2 id="variations-title" className="font-display text-2xl text-deep-burgundy">Pick one to edit</h2>
          <DevNotice notice={result.notice} />
          <ContextUsedNote used={result.context_used} />
          <ol className="grid gap-4">
            {result.variations.map((v, i) => (
              <li key={v.id} className="card p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-rose">Version {i + 1}</p>
                <p className="mt-2 whitespace-pre-wrap text-[16px] leading-relaxed text-charcoal">{v.body}</p>
                <button type="button" className="btn-secondary mt-4 py-2 text-sm" disabled={choose.isPending}
                  onClick={() => choose.mutate(v.id)}>
                  Use this one
                </button>
              </li>
            ))}
          </ol>
          <FormError message={errorMessage(choose.error)} />
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-ghost" onClick={() => setResult(null)}>Change the settings</button>
            <p className="self-center text-sm text-muted-rose">All three are kept in the greeting&apos;s history.</p>
          </div>
        </section>
      )}
    </div>
  );
}

export default function NewGreetingPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-4xl animate-pulse rounded-xl bg-white/60" />}>
      <Composer />
    </Suspense>
  );
}
