"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { formatRupees } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";

const d = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" }) : "—");

export default function ReceiptPage() {
  const { id } = useParams<{ id: string }>();
  const r = useQuery({ queryKey: ["billing", "receipt", id], queryFn: () => api.billing.receipt(id) });
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/app/settings/billing" className="text-sm text-metallic-crimson hover:underline">← Plan &amp; billing</Link>
        {r.data && <button type="button" className="btn-secondary !px-4 !py-2 text-sm" onClick={() => window.print()}>Print or save as PDF</button>}
      </div>
      <FormError message={errorMessage(r.error)} />
      {r.data && (
        <article className="card space-y-6 p-8 print:border-0 print:shadow-none">
          <header className="flex items-start justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl text-deep-burgundy">Receipt</h1>
              <p className="text-sm text-muted-rose">{r.data.receipt_number}</p>
            </div>
            <p className="font-display text-2xl text-metallic-crimson">{r.data.seller}</p>
          </header>
          {r.data.simulated && <p className="rounded-lg bg-[#FFF4E5] px-4 py-2 text-sm text-[#8A4B00]">Simulated — no money was charged.</p>}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            <dt className="text-muted-rose">Billed to</dt><dd>{r.data.account_name}</dd>
            <dt className="text-muted-rose">Date paid</dt><dd>{d(r.data.paid_at)}</dd>
            <dt className="text-muted-rose">Item</dt><dd>{r.data.description}</dd>
            <dt className="text-muted-rose">Period</dt><dd>{d(r.data.period_start)} – {d(r.data.period_end)}</dd>
            <dt className="text-muted-rose">Paid through</dt><dd>{r.data.provider_label}{r.data.method ? ` (${r.data.method})` : ""}</dd>
            <dt className="text-muted-rose">Status</dt><dd>{r.data.status === "refunded" ? "Refunded" : "Paid"}</dd>
          </dl>
          <p className="flex items-baseline justify-between border-t border-muted-rose/20 pt-4">
            <span className="text-muted-rose">Total</span>
            <span className="font-display text-3xl text-deep-burgundy">{formatRupees(r.data.amount_paise, r.data.currency)}</span>
          </p>
          <p className="text-xs text-muted-rose">{r.data.note}</p>
        </article>
      )}
    </div>
  );
}
