-- ============================================================================
-- LLUVIA — Migration 0007: Billing (Phase 7, spec §29, §30.9)
--
-- * One live subscription per account (already enforced by
--   subscriptions_one_live_per_user). The same Plus applies on web and mobile,
--   whichever store it was bought in.
-- * Paid status is only ever set by the API after server-side verification:
--   a Razorpay signature checked with the key secret and the subscription
--   fetched from Razorpay, a signed webhook, a Google Play purchase checked with
--   the Play Developer API, or an App Store transaction whose signature chains
--   to Apple's root certificate. A client saying "payment succeeded" is never
--   enough on its own.
-- * Failed renewals get a grace period before falling back to Free. Nothing the
--   person created is deleted when Plus ends; over-limit items stay readable,
--   editable, exportable and deletable, and only adding more is blocked.
-- * Development has an explicitly simulated checkout (no money moves). Every
--   row it creates is flagged `simulated` and labelled as such in the UI.
-- ============================================================================

alter table public.subscriptions add column grace_until timestamptz;
alter table public.subscriptions add column last_payment_at timestamptz;
alter table public.subscriptions add column store_product_id text check (char_length(store_product_id) <= 120);
alter table public.subscriptions add column simulated boolean not null default false;
alter type public.billing_provider add value if not exists 'dev';

-- Billing messages (payment failed, Plus ended) appear in the notification centre.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('occasion_reminder', 'journal_reminder', 'custom_reminder', 'greeting_reminder',
                  'approval_request', 'delivery_update', 'billing'));

-- A checkout the person started (Razorpay subscription created, or a simulated one in development).
create table public.billing_checkouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null check (provider in ('razorpay', 'dev')),
  provider_ref text not null check (char_length(provider_ref) <= 120),
  plan_code public.plan_code not null references public.subscription_plans (code),
  billing_interval text not null check (billing_interval in ('month', 'year')),
  status text not null default 'created' check (status in ('created', 'completed', 'failed', 'abandoned')),
  simulated boolean not null default false,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (provider, provider_ref)
);
create index billing_checkouts_user_idx on public.billing_checkouts (user_id, created_at desc);

-- Billing history: every charge (successful or failed) and refund the providers reported.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  subscription_id uuid references public.subscriptions (id) on delete set null,
  provider text not null check (provider in ('razorpay', 'google_play', 'app_store', 'dev')),
  provider_payment_id text not null check (char_length(provider_payment_id) <= 200),
  amount_paise integer not null check (amount_paise >= 0),
  currency text not null default 'INR' check (char_length(currency) = 3),
  status text not null check (status in ('captured', 'failed', 'refunded')),
  description text not null default '' check (char_length(description) <= 200),
  method text check (char_length(method) <= 40),
  failure_reason text check (char_length(failure_reason) <= 300),
  receipt_number text unique check (char_length(receipt_number) <= 40),
  period_start timestamptz,
  period_end timestamptz,
  simulated boolean not null default false,
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (provider, provider_payment_id)
);
create index payments_user_idx on public.payments (user_id, paid_at desc);

-- Gift orders (spec §32 "gift_orders") are intentionally not created: real-money gifting stays disabled until
-- commercial agreements and provider integrations exist (§27).

alter table public.billing_checkouts enable row level security;
alter table public.payments enable row level security;
create policy billing_checkouts_self_select on public.billing_checkouts for select using (user_id = auth.uid());
create policy payments_self_select on public.payments for select using (user_id = auth.uid());
