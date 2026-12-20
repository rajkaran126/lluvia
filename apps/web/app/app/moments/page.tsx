"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { MomentSummary } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { Icons } from "@/components/icons";
import { Slideshows } from "@/components/moments/Slideshows";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCelebrations, useMoments, useMomentsStatus } from "@/lib/queries";

const STATUS: Record<MomentSummary["status"], { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "chip-muted" },
  published: { label: "Live", cls: "chip-strong" },
  unpublished: { label: "Unpublished", cls: "chip-muted" },
};

export default function MomentsPage() {
  const qc = useQueryClient();
  const pages = useMoments();
  const status = useMomentsStatus();
  const [deleting, setDeleting] = useState<MomentSummary | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.moments.remove(id),
    onSuccess: () => { setDeleting(null); void invalidateCelebrations(qc); },
  });
  const u = status.data?.usage;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">LLUVIA Moments</p>
          <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Surprise pages</h1>
          <p className="mt-2 max-w-xl text-charcoal/75">
            Make a little website for someone — a cake to blow out, a gift to unwrap, your story, a wall of wishes — and
            share a private link. They don&apos;t need an account.
          </p>
        </div>
        <Link href="/app/moments/create" className="btn-primary"><Icons.plus className="h-4 w-4" />Create a surprise</Link>
      </header>

      {u && (
        <p className="text-sm text-muted-rose">
          Published this month: {u.used} of {u.limit}. A page counts once, the first time you publish it; editing and
          republishing don&apos;t count again.
        </p>
      )}
      <FormError message={errorMessage(pages.error ?? remove.error)} />

      {pages.isLoading ? <div className="h-40 animate-pulse rounded-xl bg-soft-blush/50" /> : pages.data?.length === 0 ? (
        <div className="card p-10 text-center">
          <Icons.moments className="mx-auto h-10 w-10 text-metallic-crimson" />
          <p className="mt-4 font-display text-2xl text-deep-burgundy">No surprise pages yet</p>
          <p className="mt-2 text-charcoal/75">Start from a template — birthdays, anniversaries, invitations and more.</p>
          <Link href="/app/moments/create" className="btn-primary mt-6">Choose a template</Link>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {pages.data?.map((p) => (
            <li key={p.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link href={`/app/moments/${p.id}/editor`} className="font-display text-xl text-deep-burgundy hover:underline">{p.title}</Link>
                  <p className="mt-1 text-sm text-muted-rose">
                    {p.contact_name ? `For ${p.contact_name} · ` : ""}{p.section_count} sections · edited {new Date(p.updated_at).toLocaleDateString()}
                  </p>
                </div>
                <span className={STATUS[p.status].cls}>{STATUS[p.status].label}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {p.has_password && <span className="chip-muted"><Icons.lock className="h-3 w-3" />Password</span>}
                {p.unlock_at && new Date(p.unlock_at) > new Date() && <span className="chip-muted"><Icons.clock className="h-3 w-3" />Opens {new Date(p.unlock_at).toLocaleDateString()}</span>}
                {p.pending_messages > 0 && <span className="chip-strong">{p.pending_messages} message{p.pending_messages === 1 ? "" : "s"} to review</span>}
                {p.rsvps > 0 && <span className="chip">{p.rsvps} RSVP{p.rsvps === 1 ? "" : "s"}</span>}
              </div>
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                <Link href={`/app/moments/${p.id}/editor`} className="btn-secondary !px-4 !py-2 text-sm"><Icons.pen className="h-4 w-4" />Edit</Link>
                {p.public_url && (
                  <a href={p.public_url} target="_blank" rel="noopener noreferrer" className="btn-ghost text-sm">
                    <Icons.external className="h-4 w-4" />Open live page<span className="sr-only"> (opens a new tab)</span>
                  </a>
                )}
                <button type="button" className="btn-ghost ml-auto text-sm text-[#A30E19]" onClick={() => setDeleting(p)}
                  aria-label={`Delete ${p.title}`}><Icons.trash className="h-4 w-4" /></button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Slideshows />

      <ConfirmDialog open={deleting !== null} danger busy={remove.isPending} title={`Delete “${deleting?.title}”?`}
        body="The page, its link, the messages and RSVPs people left, and its counts are deleted. This can't be undone."
        confirmLabel="Delete" onConfirm={() => deleting && remove.mutate(deleting.id)} onCancel={() => setDeleting(null)} />
    </div>
  );
}
