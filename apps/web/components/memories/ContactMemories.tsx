"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ContactDetail, Memory, Starters } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { MemoryCard } from "@/components/memories/MemoryCard";
import { MemoryDialog } from "@/components/memories/MemoryDialog";
import { DevNotice } from "@/components/wishes/GreetingControls";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateIntelligence, useIntelligenceStatus, useMemories } from "@/lib/queries";
import { copyText } from "@/lib/wishes";

/** Memories about one person, plus (Plus) conversation starters drawn from what AI may use. */
export function ContactMemories({ contact }: { contact: ContactDetail }) {
  const qc = useQueryClient();
  const memories = useMemories({ contact_id: contact.id, limit: 50 });
  const status = useIntelligenceStatus();
  const [editing, setEditing] = useState<Memory | "new" | null>(null);
  const [deleting, setDeleting] = useState<Memory | null>(null);
  const [starters, setStarters] = useState<Starters | null>(null);
  const [copied, setCopied] = useState<number | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.memories.remove(id),
    onSuccess: () => { setDeleting(null); void invalidateIntelligence(qc); },
  });
  const toggle = useMutation({
    mutationFn: (m: Memory) => api.memories.update(m.id, { version: m.version, ai_allowed: !m.ai_allowed }),
    onSuccess: () => void invalidateIntelligence(qc),
  });
  const suggest = useMutation({
    mutationFn: () => api.intelligence.starters(contact.id),
    onSuccess: (s) => { setStarters(s); void invalidateIntelligence(qc); },
  });
  const items = memories.data?.items ?? [];
  const id = "card-memories";

  return (
    <section aria-labelledby={id} className="card p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="font-display text-xl text-deep-burgundy">Memories</h2>
        <button type="button" className="btn-ghost px-3 py-1.5" onClick={() => setEditing("new")}><Icons.plus className="h-4 w-4" />Add</button>
      </div>
      <div className="mt-4 space-y-4">
        <FormError message={errorMessage(remove.error ?? toggle.error)} />
        {items.length === 0 ? (
          <p className="text-sm text-muted-rose">Nothing yet. Keep moments you&apos;ve shared, things they love, or what they told you.</p>
        ) : (
          <ul className="space-y-3">
            {items.slice(0, 6).map((m) => (
              <MemoryCard key={m.id} m={m} onEdit={() => setEditing(m)} onDelete={() => setDeleting(m)} onToggleAI={() => toggle.mutate(m)} />
            ))}
          </ul>
        )}
        {items.length > 6 && (
          <Link href={`/app/memories?contact=${contact.id}`} className="text-sm font-medium text-metallic-crimson hover:underline">
            All {items.length} memories
          </Link>
        )}

        <div className="border-t border-muted-rose/10 pt-4">
          <h3 className="font-medium text-deep-burgundy">Conversation starters</h3>
          {!status.data?.advanced_memory_on_plan ? (
            <p className="mt-1 text-sm text-muted-rose">Part of <Link href="/app/settings#plan" className="underline">LLUVIA Plus</Link>.</p>
          ) : !status.data.ai.available ? (
            <p className="mt-1 text-sm text-muted-rose">AI isn&apos;t set up on this server yet.</p>
          ) : !contact.ai_context_allowed ? (
            <p className="mt-1 text-sm text-muted-rose">AI may not use what you&apos;ve saved about {contact.first_name || contact.display_name}, so starters would be generic.</p>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted-rose">Ideas based on memories and details you&apos;ve allowed AI to use.</p>
              <button type="button" className="btn-secondary mt-2" disabled={suggest.isPending} onClick={() => suggest.mutate()}>
                <Icons.sparkle className="h-4 w-4" />{suggest.isPending ? "Thinking…" : starters ? "Suggest again" : "Suggest starters"}
              </button>
            </>
          )}
          <FormError message={errorMessage(suggest.error)} />
          {starters && (
            <div className="mt-3 space-y-2" aria-live="polite">
              <DevNotice notice={starters.notice} />
              <ul className="space-y-2">
                {starters.starters.map((s, i) => (
                  <li key={i} className="flex items-start gap-2 rounded-lg bg-soft-blush/50 px-3 py-2 text-sm">
                    <span className="flex-1">{s.text}</span>
                    <button type="button" className="text-xs font-medium text-metallic-crimson hover:underline"
                      onClick={async () => { if (await copyText(s.text)) { setCopied(i); setTimeout(() => setCopied(null), 1500); } }}>
                      {copied === i ? "Copied" : "Copy"}
                    </button>
                  </li>
                ))}
              </ul>
              {starters.context_used.memories.length > 0 && (
                <p className="text-xs text-muted-rose">Used: {starters.context_used.memories.map((m) => m.title).join(", ")}</p>
              )}
            </div>
          )}
        </div>
      </div>
      <MemoryDialog open={editing !== null} editing={editing === "new" ? null : editing}
        initial={editing === "new" ? { contact_id: contact.id } : undefined} onClose={() => setEditing(null)} />
      <ConfirmDialog open={deleting !== null} title="Delete this memory?" danger busy={remove.isPending}
        body={<>“{deleting?.title}” will be deleted permanently.</>}
        confirmLabel="Delete" onConfirm={() => deleting && remove.mutate(deleting.id)} onCancel={() => setDeleting(null)} />
    </section>
  );
}
