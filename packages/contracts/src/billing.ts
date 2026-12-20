/** Phase 7: billing (spec §29). Mirrors apps/api/app/schemas/billing.py. */
import type { UUID } from "./index";

export type BillingProvider = "none" | "razorpay" | "google_play" | "app_store" | "dev";
export type BillingInterval = "month" | "year";

export interface SubscriptionInfo {
  id: UUID;
  plan: "free" | "plus";
  status: "active" | "trialing" | "past_due" | "grace" | "cancelled" | "expired";
  provider: BillingProvider;
  provider_label: string;
  interval: "none" | BillingInterval;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  grace_until: string | null;
  /** Development simulation: no money moved. */
  simulated: boolean;
  /** Where it's managed: on the web (cancel in LLUVIA) or in the store that sold it. */
  managed_in: "web" | "google_play" | "app_store" | "none";
}

export interface UsageLine {
  key: string;
  label: string;
  used: number;
  limit: number;
  period: "month" | "total";
  unit: "count" | "bytes";
}

export interface BillingStatus {
  plan: "free" | "plus";
  plan_name: string;
  subscription: SubscriptionInfo | null;
  prices: { month: number; year: number };
  checkout: { razorpay: boolean; dev_simulation: boolean; google_play: boolean; app_store: boolean };
  usage: UsageLine[];
  over_limit: string[];
  granted: string[];
  grace_days: number;
  store_products: Record<string, string>;
  /** Passed to Google Play as the obfuscated account ID so a purchase can't be claimed by another account. */
  account_token: string;
}

export interface CheckoutOut {
  checkout_id: UUID;
  provider: "razorpay" | "dev";
  simulated: boolean;
  amount_paise: number;
  interval: BillingInterval;
  razorpay: { key_id: string; subscription_id: string; name: string; description: string } | null;
}

export interface BillingPayment {
  id: UUID;
  provider: BillingProvider;
  provider_label: string;
  amount_paise: number;
  currency: string;
  status: "captured" | "failed" | "refunded";
  description: string;
  method: string | null;
  failure_reason: string | null;
  receipt_number: string | null;
  period_start: string | null;
  period_end: string | null;
  simulated: boolean;
  paid_at: string;
}

export interface BillingReceipt extends BillingPayment {
  account_name: string;
  account_email: string | null;
  seller: string;
  note: string;
}

export const formatRupees = (paise: number, currency = "INR") =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);
