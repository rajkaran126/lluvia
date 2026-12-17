"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Memory, MemoryCategory, MemoryCreate } from "@lluvia/contracts";
import { MEMORY_CATEGORIES, MEMORY_CATEGORY_LABELS } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateIntelligence, useContacts } from "@/lib/queries";

export interface MemoryDraft {
  contact_id: string | null;
  category: MemoryCategory;
  title: string;
  body: string;
  happened_on: string | null;
  ai_allowed: boolean;
  is_pinned: boolean;
}

export const EMPTY_MEMORY: MemoryDraft = {
  contact_id: null, category: "other", title: "", body: "", happened_on: null, ai_allowed: true, is_pinned: false,
};

export const draftFrom = (m: Memory): MemoryDraft => ({
  contact_id: m.contact_id, category: m.category, title: m.title, body: m.body, happened_on: m.happened_on,
  ai_allowed: m.ai_allowed, is_pinned: m.is_pinned,
});

/**
 * Add or edit a memory. Used on the Memories page, a contact's page and when keeping a diary excerpt
 * (pass `source` — the person's explicit save here is the consent that's recorded).
 */
export function MemoryDialog({ open, editing, initial, source, heading, intro, onClose, onSaved }: {
  open: boolean;
  editing?: Memory | null;
  initial?: Partial<MemoryDraft>;
  source?: MemoryCreate["source"];
  heading?: string;
  intro?: React.ReactNode;
  onClose: () => void;
  onSaved?: (m: Memory) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const qc = useQueryClient();
  const contacts = useContacts({ limit: 200, sort: "name" });
  const [draft, setDraft] = useState<MemoryDraft>(EMPTY_MEMORY);
  const [duplicate, setDuplicate] = useState<Memory | null>(null);

  // Fill the form only when the dialog opens; callers may pass a new `initial` object on every render.
  const latest = useRef({ editing, initial });
  latest.current = { editing, initial };
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      const { editing: e, initial: i } = latest.current;
      setDraft(e ? draftFrom(e) : { ...EMPTY_MEMORY, ...i });
      setDuplicate(null);
      save.reset();
      if (!d.open) d.showModal();
    } else if (d.open) d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = useMutation({
    mutationFn: async (allowDuplicate: boolean) => {
      const body = { ...draft, title: draft.title.trim(), body: draft.body.trim(), happened_on: draft.happened_on || null };
      if (editing) return api.memories.update(editing.id, { version: editing.version, ...body });
      return api.memories.create({ ...body, source: source ?? null, allow_duplicate: allowDuplicate });
    },
    onSuccess: (m) => { void invalidateIntelligence(qc); onSaved?.(m); onClose(); },
    onError: (e) => {
      const err = e as { code?: string; details?: { existing?: Memory } };
      if (err.code === "possible_duplicate" && err.details?.existing) setDuplicate(err.details.existing);
    },
  });
  const err = save.error as { code?: string } | null;
  const set = <K extends keyof MemoryDraft>(k: K, v: MemoryDraft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  return (
    <dialog ref={ref} aria-labelledby="memory-dialog-title" onCancel={(e) => { e.preventDefault(); onClose(); }}
      className="w-[min(94vw,560px)] rounded-xl border border-muted-rose/10 bg-white p-0 shadow-elevated backdrop:bg-deep-burgundy/30">
      <form className="space-y-4 p-6" noValidate onSubmit={(e) => { e.preventDefault(); if (draft.title.trim()) save.mutate(false); }}>
        <h2 id="memory-dialog-title" className="font-display text-2xl text-deep-burgundy">
          {heading ?? (editing ? "Edit memory" : "Add a memory")}
        </h2>
        {intro}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="mem-person" className="label">Who it&apos;s about <span className="font-normal text-muted-rose">(optional)</span></label>
            <select id="mem-person" className="input" value={draft.contact_id ?? ""} onChange={(e) => set("contact_id", e.target.value || null)}>
              <option value="">No one in particular</option>
              {contacts.data?.items.map((c) => <option key={c.id} value={c.id}>{c.display_name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="mem-cat" className="label">Kind</label>
            <select id="mem-cat" className="input" value={draft.category} onChange={(e) => set("category", e.target.value as MemoryCategory)}>
              {MEMORY_CATEGORIES.map((c) => <option key={c} value={c}>{MEMORY_CATEGORY_LABELS[c]}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="mem-title" className="label">Memory</label>
          <input id="mem-title" className="input" required maxLength={120} value={draft.title}
            aria-invalid={save.isError && !draft.title.trim()} onChange={(e) => set("title", e.target.value)}
            placeholder="e.g. Our trip to Kochi" />
        </div>
        <div>
          <label htmlFor="mem-body" className="label">Details <span className="font-normal text-muted-rose">(optional)</span></label>
          <textarea id="mem-body" className="input min-h-[96px]" maxLength={2000} value={draft.body}
            onChange={(e) => set("body", e.target.value)} />
          <p className="mt-1 text-right text-xs text-muted-rose">{draft.body.length}/2000</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="mem-date" className="label">When <span className="font-normal text-muted-rose">(optional)</span></label>
            <input id="mem-date" type="date" className="input" value={draft.happened_on ?? ""} onChange={(e) => set("happened_on", e.target.value || null)} />
          </div>
          <div className="space-y-2 pt-1">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 accent-[#C9184A]" checked={draft.ai_allowed} onChange={(e) => set("ai_allowed", e.target.checked)} />
              <span><span className="font-medium text-deep-burgundy">AI may use this</span>
                <span className="block text-muted-rose">For greetings and Muse, when you allow it.</span></span>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="accent-[#C9184A]" checked={draft.is_pinned} onChange={(e) => set("is_pinned", e.target.checked)} />
              <span className="font-medium text-deep-burgundy">Pin</span>
            </label>
          </div>
        </div>
        {duplicate ? (
          <div role="alert" className="rounded-lg border border-metallic-rose-gold/50 bg-soft-blush/60 p-3 text-sm text-deep-burgundy">
            <p>You already have a memory like this: <strong>{duplicate.title}</strong>.</p>
            <div className="mt-2 flex gap-2">
              <button type="button" className="btn-secondary" onClick={onClose}>Keep the existing one</button>
              <button type="button" className="btn-ghost" disabled={save.isPending} onClick={() => save.mutate(true)}>Save anyway</button>
            </div>
          </div>
        ) : (
          <FormError message={err && err.code !== "possible_duplicate" ? errorMessage(save.error) : null} />
        )}
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={save.isPending || !draft.title.trim()}>
            {save.isPending ? "Saving…" : "Save memory"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
