"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { JournalAITask, JournalAssist, MemoryProposal } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { MemoryDialog } from "@/components/memories/MemoryDialog";
import { DevNotice } from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateIntelligence, useContacts, useIntelligenceStatus, usePreferences } from "@/lib/queries";
import { copyText } from "@/lib/wishes";

const ENTRY_TASKS: { task: JournalAITask; label: string }[] = [
  { task: "summary", label: "Summarise" },
  { task: "reflection", label: "Reflect" },
  { task: "gratitude", label: "Find gratitude" },
  { task: "achievements", label: "Find achievements" },
  { task: "grammar", label: "Fix grammar" },
  { task: "organise", label: "Organise" },
];

/** Shows an AI result with what the entries say kept apart from the AI's own interpretation. */
export function AssistResult({ result, title, onSaved }: { result: JournalAssist; title: string; onSaved?: () => void }) {
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const save = useMutation({
    mutationFn: () => api.journalAI.saveReflection({
      kind: result.task as "summary", title, period_start: result.scope[0]?.date ?? null,
      period_end: result.scope.at(-1)?.date ?? null, entry_ids: result.scope.map((s) => s.id),
      recorded: result.recorded, reflection: result.generated, provider: result.provider,
    }),
    onSuccess: () => { void invalidateIntelligence(qc); onSaved?.(); },
  });
  const textTask = result.task === "grammar" || result.task === "organise";
  return (
    <div className="space-y-3 rounded-lg border border-muted-rose/15 bg-white p-4" aria-live="polite">
      <DevNotice notice={result.notice} />
      {result.recorded.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-rose">What you wrote</h4>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-charcoal/90">
            {result.recorded.map((r, i) => <li key={i}>{r.text}</li>)}
          </ul>
        </div>
      )}
      {result.generated && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-rose">
            {textTask ? "Suggested text (not applied to your entry)" : "AI reflection — generated, not something you wrote"}
          </h4>
          <p className="mt-1 whitespace-pre-line text-sm text-charcoal/90">{result.generated}</p>
        </div>
      )}
      {(result.skipped.not_allowed + result.skipped.sealed + result.skipped.vault + result.skipped.over_limit) > 0 && (
        <p className="text-xs text-muted-rose">
          Left out: {[result.skipped.not_allowed && `${result.skipped.not_allowed} not allowed for AI`,
            result.skipped.vault && `${result.skipped.vault} in the Vault`, result.skipped.sealed && `${result.skipped.sealed} sealed`,
            result.skipped.over_limit && `${result.skipped.over_limit} over the limit`].filter(Boolean).join(", ")}.
        </p>
      )}
      <FormError message={errorMessage(save.error)} />
      <div className="flex flex-wrap gap-2">
        {textTask && (
          <button type="button" className="btn-ghost" onClick={async () => { if (await copyText(result.generated)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }}>
            {copied ? "Copied" : "Copy"}
          </button>
        )}
        {result.can_save && !save.isSuccess && (
          <button type="button" className="btn-secondary" disabled={save.isPending} onClick={() => save.mutate()}>Save reflection</button>
        )}
        {save.isSuccess && <span role="status" className="text-sm text-[#1B6B3A]">Saved to <Link href="/app/journal/reflect" className="underline">Reflections</Link></span>}
      </div>
    </div>
  );
}

/**
 * AI help and "keep as a memory" for one entry. `getText` returns the entry's current plain text and
 * `getSelection` the selected text; `flush` makes sure the server has the latest words.
 */
export function EntryAI({ entryId, isVault, aiAllowed, onServer, getText, getSelection, flush, entryDate }: {
  entryId: string;
  isVault: boolean;
  aiAllowed: boolean;
  onServer: boolean;
  getText: () => string;
  getSelection: () => string;
  flush: () => Promise<void>;
  entryDate: string;
}) {
  const status = useIntelligenceStatus();
  const prefs = usePreferences();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [vaultOK, setVaultOK] = useState(false);
  const [result, setResult] = useState<JournalAssist | null>(null);
  const [keeping, setKeeping] = useState(false);
  const [excerpt, setExcerpt] = useState("");
  const [person, setPerson] = useState("");
  const [tidy, setTidy] = useState(false);
  const [proposal, setProposal] = useState<MemoryProposal | null>(null);
  const excerptRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (keeping) excerptRef.current?.focus(); }, [keeping]);

  const journalAI = Boolean(status.data?.journal_ai_on_plan && prefs.data?.journal_ai_enabled && status.data.ai.available);
  const canAssist = journalAI && (isVault ? vaultOK : aiAllowed);

  const assist = useMutation({
    mutationFn: async (task: JournalAITask) => {
      await flush();
      const text = getText();
      if (task === "grammar" || task === "organise") return api.journalAI.assist({ task, text: getSelection() || text });
      if (isVault) return api.journalAI.assist({ task, vault_items: [{ entry_id: entryId, text }], vault_confirmed: true });
      return api.journalAI.assist({ task, entry_ids: [entryId] });
    },
    onSuccess: setResult,
  });
  const propose = useMutation({
    mutationFn: async () => {
      await flush();
      return api.memories.propose({ entry_id: entryId, excerpt: excerpt.trim(), contact_id: person || null,
        vault_confirmed: isVault, use_ai: tidy });
    },
    onSuccess: (p) => { setProposal(p); setKeeping(false); },
  });

  const startKeeping = () => { setExcerpt(getSelection().slice(0, 2000)); setProposal(null); propose.reset(); setKeeping(true); };

  return (
    <section aria-labelledby={`ai-h-${entryId}`} className="mt-6 rounded-xl border border-muted-rose/15 bg-white/70 p-5">
      <h3 id={`ai-h-${entryId}`} className="font-medium text-deep-burgundy">Memories &amp; AI</h3>

      <div className="mt-3">
        <button type="button" className="btn-secondary" disabled={!onServer} onClick={startKeeping}>Keep a line as a memory</button>
        {!onServer && <p className="mt-1 text-xs text-muted-rose">Available once this entry has synced.</p>}
        {keeping && (
          <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); if (excerpt.trim()) propose.mutate(); }}>
            <div>
              <label htmlFor={`excerpt-${entryId}`} className="label">The part to keep</label>
              <textarea ref={excerptRef} id={`excerpt-${entryId}`} className="input min-h-[72px]" maxLength={2000} value={excerpt}
                onChange={(e) => setExcerpt(e.target.value)} aria-describedby={`excerpt-hint-${entryId}`} />
              <p id={`excerpt-hint-${entryId}`} className="mt-1 text-xs text-muted-rose">
                Select text in your entry first, or paste a sentence from it. Only this part is kept — the rest of your entry isn&apos;t.
              </p>
            </div>
            <div>
              <label htmlFor={`excerpt-person-${entryId}`} className="label">About <span className="font-normal text-muted-rose">(optional)</span></label>
              <select id={`excerpt-person-${entryId}`} className="input" value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">No one in particular</option>
                {contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
              </select>
            </div>
            {journalAI && (aiAllowed || isVault) && (
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 accent-[#C9184A]" checked={tidy} onChange={(e) => setTidy(e.target.checked)} />
                <span>Tidy it into a memory with AI <span className="block text-muted-rose">Sends only this excerpt. Uses your AI assistance allowance.</span></span>
              </label>
            )}
            {isVault && (
              <p className="rounded-lg bg-[#FFF4E5] px-3 py-2 text-sm text-[#8A4B00]">
                This is a Vault entry. A memory is stored outside the Vault, protected by your account but not end-to-end encrypted.
              </p>
            )}
            <FormError message={errorMessage(propose.error)} />
            <div className="flex gap-2">
              <button type="submit" className="btn-primary" disabled={!excerpt.trim() || propose.isPending}>
                {propose.isPending ? "Preparing…" : "Review memory"}
              </button>
              <button type="button" className="btn-ghost" onClick={() => setKeeping(false)}>Cancel</button>
            </div>
          </form>
        )}
      </div>

      <div className="mt-5 border-t border-muted-rose/10 pt-4">
        <p className="text-sm font-medium text-deep-burgundy">Journal AI</p>
        {!status.data ? null : !status.data.journal_ai_on_plan ? (
          <p className="mt-1 text-sm text-muted-rose">Summaries and reflections on your entries are part of <Link className="underline" href="/app/settings#plan">LLUVIA Plus</Link>.</p>
        ) : !status.data.ai.available ? (
          <p className="mt-1 text-sm text-muted-rose">AI isn&apos;t set up on this server yet.</p>
        ) : !prefs.data?.journal_ai_enabled ? (
          <p className="mt-1 text-sm text-muted-rose">Off. Turn on Journal AI in <Link className="underline" href="/app/settings#intelligence">Settings</Link> to use it.</p>
        ) : !isVault && !aiAllowed ? (
          <p className="mt-1 text-sm text-muted-rose">AI may not read this entry. Turn on “AI may read this entry” below to use it here.</p>
        ) : (
          <>
            {isVault && (
              <label className="mt-2 flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-1 accent-[#C9184A]" checked={vaultOK} onChange={(e) => setVaultOK(e.target.checked)} />
                <span>Send this Vault entry&apos;s words to the AI service for this request
                  <span className="block text-muted-rose">It&apos;s decrypted on this device and not stored by LLUVIA. Results from Vault entries can&apos;t be saved.</span></span>
              </label>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {ENTRY_TASKS.map((t) => (
                <button key={t.task} type="button" className="btn-ghost border border-muted-rose/20" disabled={!canAssist || assist.isPending}
                  onClick={() => assist.mutate(t.task)}>{t.label}</button>
              ))}
            </div>
            {assist.isPending && <p role="status" className="mt-2 text-sm text-muted-rose">Working…</p>}
            <FormError message={errorMessage(assist.error)} />
            {result && <div className="mt-3"><AssistResult result={result} title={`Entry of ${entryDate}`} /></div>}
          </>
        )}
      </div>

      <MemoryDialog open={proposal !== null} heading="Keep this as a memory?"
        intro={<p className="text-sm text-muted-rose">Review and edit it. Saving records that you chose to keep it, and links it to this entry.
          {proposal?.notice ? ` ${proposal.notice}` : ""}{proposal?.duplicate_of ? ` You already have a similar memory: “${proposal.duplicate_of.title}”.` : ""}</p>}
        initial={proposal ? { contact_id: proposal.contact_id, category: proposal.category, title: proposal.title, body: proposal.body,
          happened_on: proposal.happened_on } : undefined}
        source={proposal ? { type: "journal_entry", id: entryId, consent: true } : null}
        onClose={() => setProposal(null)} />
    </section>
  );
}
