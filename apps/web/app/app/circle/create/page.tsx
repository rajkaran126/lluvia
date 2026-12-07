"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ContactCreate } from "@lluvia/contracts";
import { newIdempotencyKey } from "@lluvia/api-client";
import { ContactForm, emptyDraft } from "@/components/circle/ContactForm";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";
import { invalidateCircle, queryKeys, useEntitlements, useGroups } from "@/lib/queries";

export default function CreateContactPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const groups = useGroups();
  const entitlements = useEntitlements();
  // One key per "Create" intent: a retry after a dropped connection can't create a second copy.
  const key = useRef(newIdempotencyKey());
  const lastPayload = useRef<string>("");

  const create = useMutation({
    mutationFn: (payload: ContactCreate) => {
      const body = JSON.stringify(payload);
      if (body !== lastPayload.current) {
        key.current = newIdempotencyKey();
        lastPayload.current = body;
      }
      return api.contacts.create(payload, key.current);
    },
    onSuccess: (c) => {
      qc.setQueryData(queryKeys.contact(c.id), c);
      void invalidateCircle(qc);
      router.push(`/app/circle/${c.id}?created=1`);
    },
  });

  const meter = entitlements.data?.contacts;
  const full = meter ? meter.used >= meter.limit : false;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/app/circle" className="text-sm text-metallic-crimson hover:underline">← My Circle</Link>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Create Contact</h1>
        <p className="mt-1 text-charcoal/70">Only a name is needed. Everything else is optional and private to you.</p>
        {meter && (
          <p className={`mt-2 text-sm ${full ? "font-medium text-[#A30E19]" : "text-muted-rose"}`}>
            {full
              ? `Your Circle is full (${meter.limit} people on your plan). Delete someone or upgrade to add more.`
              : `${meter.limit - meter.used} of ${meter.limit} places left on your plan.`}
          </p>
        )}
      </div>
      {groups.isLoading ? (
        <div className="h-64 animate-pulse rounded-xl bg-soft-blush/50" />
      ) : (
        <ContactForm initial={emptyDraft()} groups={groups.data ?? []} withDates submitLabel="Save contact"
          submitting={create.isPending} serverError={errorMessage(create.error)}
          onSubmit={(p) => create.mutate(p)} onCancel={() => router.push("/app/circle")} />
      )}
    </div>
  );
}
