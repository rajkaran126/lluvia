"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CardCreate } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { Icons } from "@/components/icons";
import { api } from "@/lib/api";
import { CARD_SIZES, blankDoc, docForText } from "@/lib/cardDoc";
import { errorMessage } from "@/lib/circle";
import { invalidateWishes, useTemplates } from "@/lib/queries";
import { occasionLabel } from "@/lib/wishes";

function NewCard() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const templates = useTemplates("card");
  const templateId = params.get("template");
  const greetingId = params.get("greeting");
  const started = useRef(false);

  const create = useMutation({
    mutationFn: (body: CardCreate) => api.cards.create(body),
    onSuccess: (card) => { void invalidateWishes(qc); router.replace(`/app/wishes/cards/${card.id}`); },
  });

  // Opened from a template or a greeting: make the card straight away.
  useEffect(() => {
    if (started.current) return;
    if (templateId) {
      const t = templates.data?.find((x) => x.id === templateId);
      if (!t?.card_doc) return;
      started.current = true;
      create.mutate({ title: t.title, doc: t.card_doc, template_ref: t.id, greeting_id: greetingId });
    } else if (greetingId) {
      started.current = true;
      api.greetings.get(greetingId).then(
        (g) => create.mutate({ title: g.contact_name || g.recipient_name ? `Card for ${g.contact_name ?? g.recipient_name}` : "Greeting card",
          doc: docForText(g.body || "Your words"), greeting_id: g.id }),
        () => create.mutate({ title: "Untitled card", doc: blankDoc() }),
      );
    }
  }, [templateId, greetingId, templates.data, create]);

  if (templateId || greetingId) {
    return (
      <div className="mx-auto max-w-xl pt-16 text-center">
        {create.isError ? (
          <>
            <FormError message={errorMessage(create.error)} />
            <Link href="/app/wishes?tab=cards" className="btn-secondary mt-4">Back to cards</Link>
          </>
        ) : templates.isSuccess && templateId && templates.data.some((t) => t.id === templateId && t.locked) ? (
          <>
            <p className="text-charcoal/80">That template is part of LLUVIA Plus.</p>
            <Link href="/app/settings/billing" className="btn-secondary mt-4">See plans</Link>
          </>
        ) : templates.isSuccess && templateId && !templates.data.some((t) => t.id === templateId) ? (
          <>
            <p className="text-charcoal/80">That template isn&apos;t available any more.</p>
            <Link href="/app/wishes/cards/new" className="btn-secondary mt-4">Choose another</Link>
          </>
        ) : <p role="status" className="text-muted-rose">Preparing your card…</p>}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/app/wishes?tab=cards" className="btn-ghost -ml-4 mb-2"><Icons.arrowRight className="h-4 w-4 rotate-180" />Cards</Link>
      <p className="eyebrow">Card studio</p>
      <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Start a card</h1>
      <FormError message={errorMessage(create.error)} />

      <h2 className="mt-8 font-display text-2xl text-deep-burgundy">Blank</h2>
      <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {CARD_SIZES.map((s) => (
          <li key={s.id}>
            <button type="button" disabled={create.isPending} onClick={() => create.mutate({ title: "Untitled card", doc: blankDoc(s.width, s.height) })}
              className="card flex w-full flex-col items-center gap-3 p-4 hover:shadow-elevated">
              <span className="block rounded border border-muted-rose/30 bg-white" style={{ width: (s.width / s.height) * 64, height: 64 }} aria-hidden="true" />
              <span className="text-sm font-medium text-deep-burgundy">{s.label}</span>
            </button>
          </li>
        ))}
      </ul>

      <h2 className="mt-10 font-display text-2xl text-deep-burgundy">Templates</h2>
      {templates.isLoading ? <div className="mt-3 h-24 animate-pulse rounded-xl bg-white/60" /> : (
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(templates.data ?? []).map((t) => (
            <li key={t.id}>
              <button type="button" disabled={create.isPending || !t.card_doc}
                onClick={() => t.card_doc && create.mutate({ title: t.title, doc: t.card_doc, template_ref: t.id })}
                className="card flex w-full flex-col items-start p-4 text-left hover:shadow-elevated">
                <span className="font-medium text-deep-burgundy">{t.title}</span>
                <span className="text-xs text-muted-rose">{t.locked ? "LLUVIA Plus" : t.is_own ? "Yours" : t.occasion ? occasionLabel(t.occasion as never) : "Any occasion"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function NewCardPage() {
  return <Suspense fallback={null}><NewCard /></Suspense>;
}
