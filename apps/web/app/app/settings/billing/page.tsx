"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BillingInterval, BillingStatus, CheckoutOut, UsageLine } from "@lluvia/contracts";
import { formatRupees } from "@lluvia/contracts";
import { FormError } from "@/components/auth/AuthShell";
import { ConfirmDialog } from "@/components/circle/ConfirmDialog";
import { api } from "@/lib/api";
import { errorMessage } from "@/lib/circle";

type RazorpayResponse = { razorpay_payment_id: string; razorpay_subscription_id: string; razorpay_signature: string };
type RazorpayCtor = new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void };
declare global { interface Window { Razorpay?: RazorpayCtor } }

function loadRazorpay(): Promise<RazorpayCtor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Razorpay didn't load.")));
    s.onerror = () => reject(new Error("Razorpay's checkout couldn't be loaded. Check your connection."));
    document.body.appendChild(s);
  });
}

const fmtBytes = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`);
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "long" }) : "");
const KEY = ["billing", "status"];

function Meter({ u }: { u: UsageLine }) {
  const pct = u.limit ? Math.min(100, (u.used / u.limit) * 100) : u.used ? 100 : 0;
  const over = u.used > u.limit;
  const val = u.unit === "bytes" ? `${fmtBytes(u.used)} of ${fmtBytes(u.limit)}` : `${u.used} of ${u.limit}`;
  return (
    <li className="space-y-1.5">
      <div className="flex justify-between gap-3 text-sm">
        <span className="text-charcoal/85">{u.label}{u.period === "month" ? " (this month)" : ""}</span>
        <span className={over ? "font-semibold text-[#A30E19]" : "text-muted-rose"}>{val}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-soft-blush" role="progressbar" aria-label={u.label}
        aria-valuemin={0} aria-valuemax={u.limit} aria-valuenow={Math.min(u.used, u.limit)} aria-valuetext={val}>
        <div className={`h-full rounded-full ${over ? "bg-[#C1121F]" : "bg-metallic-crimson"}`} style={{ width: `${pct}%` }} />
      </div>
    </li>
  );
}

function Upgrade({ st, onDone }: { st: BillingStatus; onDone: (s: BillingStatus) => void }) {
  const [interval, setInterval] = useState<BillingInterval>("year");
  const [sim, setSim] = useState<CheckoutOut | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const save = Math.round(100 - (st.prices.year / (st.prices.month * 12)) * 100);

  const start = async () => {
    setError(null); setBusy(true);
    try {
      const co = await api.billing.checkout(interval);
      if (co.provider === "dev") { setSim(co); return; }
      const Razorpay = await loadRazorpay();
      const rz = new Razorpay({
        key: co.razorpay!.key_id, subscription_id: co.razorpay!.subscription_id, name: co.razorpay!.name,
        description: co.razorpay!.description, theme: { color: "#A4133C" },
        handler: async (r: RazorpayResponse) => {
          try { onDone(await api.billing.verifyRazorpay({ checkout_id: co.checkout_id, ...r })); }
          catch (e) { setError(e); }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rz.on("payment.failed", () => setError(new Error("The payment didn't go through. You haven't been upgraded; you can try again.")));
      rz.open();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const finishSim = async (outcome: "success" | "failure") => {
    if (!sim) return;
    setBusy(true);
    try { onDone(await api.billing.devComplete(sim.checkout_id, outcome)); setSim(null); }
    catch (e) { setError(e); } finally { setBusy(false); }
  };

  if (!st.checkout.razorpay && !st.checkout.dev_simulation) {
    return <p className="text-charcoal/80">Payments aren&apos;t set up on this server yet, so upgrading isn&apos;t possible here.</p>;
  }
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="label">Billing</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["year", "month"] as BillingInterval[]).map((i) => (
            <label key={i} className={`cursor-pointer rounded-xl border p-4 ${interval === i ? "border-metallic-crimson bg-soft-blush/50" : "border-muted-rose/25 bg-white"}`}>
              <input type="radio" name="interval" className="sr-only" checked={interval === i} onChange={() => setInterval(i)} />
              <span className="block font-display text-2xl text-deep-burgundy">{formatRupees(i === "year" ? st.prices.year : st.prices.month)}</span>
              <span className="text-sm text-charcoal/80">{i === "year" ? `a year — about ${save}% less than monthly` : "a month"}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <FormError message={errorMessage(error)} />
      {!sim ? (
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void start()}>
          {busy ? "Opening checkout…" : st.checkout.razorpay ? "Upgrade with Razorpay" : "Upgrade (simulated)"}
        </button>
      ) : (
        <div role="dialog" aria-labelledby="sim-h" className="space-y-3 rounded-xl border border-metallic-rose-gold/60 bg-soft-blush/60 p-4">
          <p id="sim-h" className="font-medium text-deep-burgundy">Development checkout — simulation</p>
          <p className="text-sm text-charcoal/85">No payment provider is connected. Nothing is charged and no card details are asked for. The result is labelled “simulated” everywhere.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary !py-2" disabled={busy} onClick={() => void finishSim("success")}>Simulate a successful payment of {formatRupees(sim.amount_paise)}</button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => void finishSim("failure")}>Simulate a declined card</button>
            <button type="button" className="btn-ghost" onClick={() => setSim(null)}>Cancel</button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-rose">
        {st.checkout.razorpay ? "Payments are handled by Razorpay; LLUVIA never sees your card or UPI details. " : ""}
        Plus is on your account, so it works on the web and in the app. Cancel any time; Plus stays until the end of the period you paid for.
      </p>
    </div>
  );
}

export default function BillingPage() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: KEY, queryFn: api.billing.status });
  const payments = useQuery({ queryKey: ["billing", "payments"], queryFn: api.billing.payments });
  const [confirmCancel, setConfirmCancel] = useState(false);
  const apply = (s: BillingStatus) => {
    qc.setQueryData(KEY, s);
    void qc.invalidateQueries({ queryKey: ["billing", "payments"] });
    void qc.invalidateQueries({ queryKey: ["me"] });
    void qc.invalidateQueries({ queryKey: ["dashboard"] });
    void qc.invalidateQueries({ queryKey: ["celebrations"] });
    void qc.invalidateQueries({ queryKey: ["intelligence"] });
  };
  const act = useMutation({ mutationFn: (fn: () => Promise<BillingStatus>) => fn(), onSuccess: (s) => { setConfirmCancel(false); apply(s); } });
  const st = status.data;
  const sub = st?.subscription;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header>
        <Link href="/app/settings#plan" className="text-sm text-metallic-crimson hover:underline">← Settings</Link>
        <h1 className="mt-2 font-display text-4xl text-deep-burgundy">Plan &amp; billing</h1>
      </header>
      <FormError message={errorMessage(status.error ?? act.error)} />
      {!st ? <div className="h-40 animate-pulse rounded-xl bg-soft-blush/50" /> : (
        <>
          <section aria-labelledby="plan-h" className="card space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="plan-h" className="font-display text-2xl text-deep-burgundy">{st.plan === "plus" ? "LLUVIA Plus" : "LLUVIA Free"}</h2>
              {sub?.simulated && <span className="chip-strong">Simulated — no money moved</span>}
            </div>
            {sub ? (
              <div className="space-y-2 text-[15px] text-charcoal/85">
                <p>{sub.interval === "year" ? "Yearly" : "Monthly"} through {sub.provider_label}.{" "}
                  {sub.status === "past_due" ? null : sub.cancel_at_period_end ? `Ends on ${fmtDate(sub.current_period_end)}; it won't renew.`
                    : sub.current_period_end ? `Renews on ${fmtDate(sub.current_period_end)}.` : null}</p>
                {(sub.status === "past_due" || sub.status === "grace") && (
                  <p role="alert" className="rounded-lg bg-[#FFF4E5] px-4 py-3 text-sm text-[#8A4B00]">
                    The last payment didn&apos;t go through. Plus stays on until {fmtDate(sub.grace_until)} — update your payment method
                    {sub.managed_in === "google_play" ? " in Google Play" : sub.managed_in === "app_store" ? " in the App Store" : " with Razorpay"} to keep it.
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {sub.managed_in === "web" && !sub.cancel_at_period_end && (
                    <button type="button" className="btn-secondary !px-4 !py-2 text-sm" onClick={() => setConfirmCancel(true)}>Cancel Plus</button>
                  )}
                  {sub.managed_in === "google_play" && <a className="btn-secondary !px-4 !py-2 text-sm" href="https://play.google.com/store/account/subscriptions" target="_blank" rel="noopener noreferrer">Manage in Google Play<span className="sr-only"> (opens a new tab)</span></a>}
                  {sub.managed_in === "app_store" && <a className="btn-secondary !px-4 !py-2 text-sm" href="https://apps.apple.com/account/subscriptions" target="_blank" rel="noopener noreferrer">Manage in the App Store<span className="sr-only"> (opens a new tab)</span></a>}
                  {!sub.simulated && <button type="button" className="btn-ghost text-sm" disabled={act.isPending} onClick={() => act.mutate(api.billing.sync)}>Refresh status</button>}
                </div>
                {sub.simulated && (
                  <div className="mt-2 rounded-lg border border-dashed border-muted-rose/40 p-3 text-sm">
                    <p className="font-medium text-deep-burgundy">Try the subscription lifecycle (simulation)</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => act.mutate(() => api.billing.devEvent("renewal"))}>Renew</button>
                      <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => act.mutate(() => api.billing.devEvent("renewal_failed"))}>Fail a renewal</button>
                      <button type="button" className="btn-ghost !py-1 text-sm" onClick={() => act.mutate(() => api.billing.devEvent("expire"))}>End it now</button>
                    </div>
                  </div>
                )}
              </div>
            ) : st.plan === "plus" ? (
              <p className="text-charcoal/85">Plus is on your account without a paid subscription (given by LLUVIA). There&apos;s nothing to pay.</p>
            ) : (
              <>
                <p className="text-charcoal/85">Upgrade for 100 people, 50 AI greetings a month, Muse, Journal AI, voice greetings, virtual gifts, premium templates and more.{" "}
                  <Link href="/pricing" className="text-metallic-crimson underline">Compare plans</Link></p>
                <Upgrade st={st} onDone={apply} />
              </>
            )}
            {st.granted.length > 0 && <p className="text-xs text-muted-rose">Extra allowances on your account: {st.granted.join(", ")}.</p>}
          </section>

          <section aria-labelledby="use-h" className="card space-y-4 p-6">
            <h2 id="use-h" className="font-display text-2xl text-deep-burgundy">Usage</h2>
            {st.over_limit.length > 0 && (
              <p role="status" className="rounded-lg bg-soft-blush/70 px-4 py-3 text-sm text-deep-burgundy">
                You&apos;re over Free&apos;s limit for: {st.over_limit.join(", ")}. Nothing has been removed — you can still see, edit, export
                and delete everything. Adding more needs Plus or making room.
              </p>
            )}
            <ul className="grid gap-4 sm:grid-cols-2">{st.usage.map((u) => <Meter key={u.key} u={u} />)}</ul>
            <p className="text-xs text-muted-rose">Monthly allowances reset on the 1st. Limits apply to your account on every device.</p>
          </section>

          <section aria-labelledby="hist-h" className="card space-y-3 p-6">
            <h2 id="hist-h" className="font-display text-2xl text-deep-burgundy">Billing history</h2>
            {payments.data?.length === 0 && <p className="text-sm text-muted-rose">No payments yet.</p>}
            {(payments.data?.length ?? 0) > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-muted-rose"><tr><th scope="col" className="py-2 pr-3 font-medium">Date</th><th scope="col" className="py-2 pr-3 font-medium">What</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Amount</th><th scope="col" className="py-2 pr-3 font-medium">Status</th><th scope="col" className="py-2 font-medium"><span className="sr-only">Receipt</span></th></tr></thead>
                  <tbody className="divide-y divide-muted-rose/10">
                    {payments.data!.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 pr-3">{fmtDate(p.paid_at)}</td>
                        <td className="py-2 pr-3">{p.description}<span className="block text-xs text-muted-rose">{p.provider_label}</span></td>
                        <td className="py-2 pr-3">{formatRupees(p.amount_paise, p.currency)}</td>
                        <td className="py-2 pr-3">{p.status === "captured" ? "Paid" : p.status === "refunded" ? "Refunded" : `Failed${p.failure_reason ? ` — ${p.failure_reason}` : ""}`}</td>
                        <td className="py-2">{p.status === "captured" && <Link href={`/app/settings/billing/receipts/${p.id}`} className="text-metallic-crimson underline">Receipt</Link>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="end-h" className="space-y-2 px-1 text-sm text-charcoal/80">
            <h2 id="end-h" className="font-medium text-deep-burgundy">If Plus ends</h2>
            <p>Nothing you made is deleted — not diary entries, people, memories, pages or recordings. Anything over Free&apos;s limits stays
              readable, editable, exportable and deletable; you just can&apos;t add more past the limit. Automated sends stop; repeating reminders
              you already set keep running. If a renewal fails, Plus stays on for {st.grace_days} days while you fix the payment.</p>
          </section>
        </>
      )}
      <ConfirmDialog open={confirmCancel} title="Cancel LLUVIA Plus?" busy={act.isPending} confirmLabel="Cancel Plus"
        body={`Plus stays on until ${fmtDate(sub?.current_period_end ?? null)} and then you'll be on Free. Nothing you made is deleted.`}
        onConfirm={() => act.mutate(api.billing.cancel)} onCancel={() => setConfirmCancel(false)} />
    </div>
  );
}
