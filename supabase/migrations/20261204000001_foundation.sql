-- ============================================================================
-- LLUVIA — Migration 0001: Foundation (Phase 1)
-- Identity, preferences, devices, workspaces, Circle core, occasions,
-- subscriptions/entitlements/usage ledger, audit, feature flags, sync.
--
-- Later phases add their own migrations (journal, vault, memories, greetings,
-- celebrations, scheduling, communication). Supabase migrations are the single
-- source of truth for schema; the FastAPI SQLAlchemy models map onto them.
-- ============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "citext";

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.client_platform as enum ('web', 'pwa', 'android', 'ios');
create type public.workspace_kind as enum ('personal', 'organisation');
create type public.workspace_role as enum ('owner', 'admin', 'member');
create type public.relationship_type as enum (
  'family', 'friend', 'partner', 'colleague', 'mentor', 'classmate', 'professional', 'custom'
);
create type public.contact_source as enum (
  'manual', 'android_contacts', 'ios_contacts', 'browser_contact_picker', 'google_contacts', 'csv', 'vcard'
);
create type public.occasion_kind as enum ('birthday', 'anniversary', 'custom');
create type public.recurrence_freq as enum ('none', 'yearly', 'monthly', 'weekly');
create type public.feb29_policy as enum ('feb28', 'mar1');
create type public.plan_code as enum ('free', 'plus');
create type public.billing_interval as enum ('none', 'month', 'year');
create type public.subscription_status as enum ('active', 'trialing', 'past_due', 'grace', 'cancelled', 'expired');
create type public.billing_provider as enum ('none', 'razorpay', 'google_play', 'app_store');
create type public.import_status as enum ('previewing', 'confirmed', 'completed', 'failed', 'cancelled');

-- ---------------------------------------------------------------------------
-- Shared trigger: maintain updated_at and optimistic-concurrency version
-- ---------------------------------------------------------------------------
create or replace function public.touch_row()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  preferred_language text not null default 'en',
  timezone text not null default 'Asia/Kolkata',
  avatar_url text,
  onboarding_completed boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_row();

create table public.user_preferences (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  notifications jsonb not null default jsonb_build_object(
    'occasion_reminders', true,
    'journal_reminders', false,
    'delivery_updates', true,
    'hide_sensitive_previews', true
  ),
  hide_journal_previews boolean not null default true,
  reduce_motion boolean not null default false,
  -- Journal AI is strictly opt-in (spec §15).
  journal_ai_enabled boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger user_preferences_touch before update on public.user_preferences
  for each row execute function public.touch_row();

create table public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform public.client_platform not null,
  device_name text not null check (char_length(device_name) <= 120),
  app_version text not null default '',
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index user_devices_user_idx on public.user_devices (user_id) where revoked_at is null;

create table public.device_push_tokens (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.user_devices (id) on delete cascade,
  provider text not null check (provider in ('expo', 'fcm', 'apns', 'webpush')),
  token text not null unique,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Workspaces (organisational use is feature-flagged; personal Journal data
-- never references a workspace — spec §28).
-- ---------------------------------------------------------------------------
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  kind public.workspace_kind not null default 'personal',
  name text not null,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.workspace_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- ---------------------------------------------------------------------------
-- Circle — contacts (Phase 2 builds the full UI; schema lands now so the
-- dashboard, limits and sync have real tables to read).
-- ---------------------------------------------------------------------------
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  workspace_id uuid references public.workspaces (id) on delete set null,
  first_name text not null default '',
  last_name text not null default '',
  display_name text not null check (char_length(display_name) between 1 and 120),
  nickname text,
  relationship_type public.relationship_type not null default 'friend',
  relationship_label text,                       -- used when relationship_type = 'custom'
  phones text[] not null default '{}',           -- E.164 normalised
  emails citext[] not null default '{}',
  organisation text,
  job_title text,
  photo_path text,                               -- private storage object path, never a public URL
  notes text,
  is_favourite boolean not null default false,
  ai_context_allowed boolean not null default true,
  archived_at timestamptz,
  deleted_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index contacts_owner_idx on public.contacts (owner_id) where deleted_at is null;
create index contacts_phones_idx on public.contacts using gin (phones);
create index contacts_emails_idx on public.contacts using gin (emails);
create trigger contacts_touch before update on public.contacts
  for each row execute function public.touch_row();

create table public.contact_preferences (
  contact_id uuid primary key references public.contacts (id) on delete cascade,
  languages text[] not null default '{}',
  channels text[] not null default '{}',
  interests text[] not null default '{}',
  hobbies text[] not null default '{}',
  favourite_colours text[] not null default '{}',
  favourite_foods text[] not null default '{}',
  gift_preferences text[] not null default '{}',
  -- Which of the above fields LLUVIA Muse may read (spec §12 "user controls which info AI uses").
  ai_allowed_fields text[] not null default '{}',
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger contact_preferences_touch before update on public.contact_preferences
  for each row execute function public.touch_row();

create table public.contact_groups (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);

create table public.contact_group_members (
  group_id uuid not null references public.contact_groups (id) on delete cascade,
  contact_id uuid not null references public.contacts (id) on delete cascade,
  primary key (group_id, contact_id)
);

create table public.contact_import_batches (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  source public.contact_source not null,
  status public.import_status not null default 'previewing',
  selected_count integer not null default 0,
  imported_count integer not null default 0,
  duplicate_count integer not null default 0,
  skipped_count integer not null default 0,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (owner_id, idempotency_key)
);

create table public.contact_import_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.contact_import_batches (id) on delete cascade,
  payload jsonb not null,                        -- normalised, field-selected preview only
  resolution text not null default 'pending' check (resolution in ('pending', 'import', 'merge', 'skip')),
  matched_contact_id uuid references public.contacts (id) on delete set null,
  created_contact_id uuid references public.contacts (id) on delete set null
);

create table public.contact_source_links (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts (id) on delete cascade,
  source public.contact_source not null,
  external_id text,                              -- device/provider identifier when available
  import_batch_id uuid references public.contact_import_batches (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index contact_source_links_unique
  on public.contact_source_links (contact_id, source, coalesce(external_id, ''));

-- ---------------------------------------------------------------------------
-- Occasions
-- ---------------------------------------------------------------------------
create table public.recurrence_rules (
  id uuid primary key default gen_random_uuid(),
  freq public.recurrence_freq not null default 'yearly',
  interval_count integer not null default 1 check (interval_count >= 1),
  rrule text,                                    -- RFC 5545 for custom rules
  feb29_policy public.feb29_policy not null default 'feb28'
);

create table public.occasions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete cascade,
  kind public.occasion_kind not null,
  title text not null check (char_length(title) between 1 and 120),
  occasion_date date not null,
  year_known boolean not null default true,
  recurrence_rule_id uuid references public.recurrence_rules (id) on delete set null,
  timezone text not null default 'Asia/Kolkata',  -- IANA zone the user meant
  reminder_offsets_days integer[] not null default '{7,1,0}',
  deleted_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index occasions_owner_idx on public.occasions (owner_id) where deleted_at is null;
create index occasions_month_day_idx on public.occasions (
  owner_id, extract(month from occasion_date), extract(day from occasion_date)
) where deleted_at is null;
create trigger occasions_touch before update on public.occasions
  for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Commercial: plans, subscriptions, entitlement overrides, usage ledger
-- Exactly two plans (spec §29). Limits are data, not code, so they can be
-- tuned for cost sustainability without a deploy.
-- ---------------------------------------------------------------------------
create table public.subscription_plans (
  code public.plan_code primary key,
  name text not null,
  monthly_price_paise integer not null,
  annual_price_paise integer,
  limits jsonb not null,
  features jsonb not null,
  active boolean not null default true
);

insert into public.subscription_plans (code, name, monthly_price_paise, annual_price_paise, limits, features) values
  ('free', 'LLUVIA Free', 0, null,
    '{"contacts":25,"ai_greetings_per_month":10,"surprise_pages_per_month":1,"journal_storage_mb":500}',
    '{"muse":false,"recurring_scheduling":false,"automated_delivery":false,"voice_greetings":false,"time_capsules":false,"together":false,"journal_ai":false,"life_replay":false,"vault":true,"diary_lock":true,"offline_journal":true}'),
  ('plus', 'LLUVIA Plus', 4900, 49900,
    '{"contacts":100,"ai_greetings_per_month":50,"surprise_pages_per_month":10,"journal_storage_mb":5000}',
    '{"muse":true,"recurring_scheduling":true,"automated_delivery":true,"voice_greetings":true,"time_capsules":true,"together":true,"journal_ai":true,"life_replay":true,"vault":true,"diary_lock":true,"offline_journal":true}');

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  plan_code public.plan_code not null references public.subscription_plans (code),
  status public.subscription_status not null default 'active',
  provider public.billing_provider not null default 'none',
  provider_subscription_id text,
  billing_interval public.billing_interval not null default 'none',
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1
);
-- One live subscription per account (account-based, not device-based).
create unique index subscriptions_one_live_per_user
  on public.subscriptions (user_id) where status in ('active', 'trialing', 'past_due', 'grace');
create unique index subscriptions_provider_ref
  on public.subscriptions (provider, provider_subscription_id) where provider_subscription_id is not null;
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function public.touch_row();

create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  key text not null,
  int_value integer,
  bool_value boolean,
  source text not null default 'admin_grant',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, key)
);

create table public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  meter text not null,                           -- e.g. ai_greetings, surprise_pages
  delta integer not null,
  period_start date not null,                    -- first day of the quota month
  reason text not null,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create index credit_ledger_period_idx on public.credit_ledger (user_id, meter, period_start);

-- ---------------------------------------------------------------------------
-- Administration, flags, sync
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  -- Metadata only. Never write diary, vault, letter or memory content here.
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

create table public.feature_flags (
  key text primary key,
  enabled boolean not null default false,
  description text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.feature_flags (key, enabled, description) values
  ('business_workspaces', false, 'LLUVIA Business organisational workspaces (spec §28)'),
  ('lluvia_secret', false, 'Anonymous greetings — disabled until abuse safeguards are validated'),
  ('lluvia_live', false, 'Synchronised virtual celebrations — future'),
  ('automated_whatsapp', false, 'Meta WhatsApp Business Platform delivery — requires verified sender'),
  ('sms_delivery', false, 'SMS — disabled until costs and compliance validated'),
  ('real_money_gifting', false, 'Physical/voucher gifting — requires merchant agreements');

create table public.sync_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  entity text not null,
  entity_id uuid not null,
  op text not null check (op in ('insert', 'update', 'delete')),
  version integer not null,
  device_id uuid references public.user_devices (id) on delete set null,
  created_at timestamptz not null default now()
);
create index sync_events_user_cursor_idx on public.sync_events (user_id, id);

-- ---------------------------------------------------------------------------
-- New-user bootstrap: profile, preferences, personal workspace, Free plan.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ws_id uuid;
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(left(new.raw_user_meta_data ->> 'display_name', 60), ''));

  insert into public.user_preferences (user_id) values (new.id);

  insert into public.workspaces (kind, name, owner_id)
  values ('personal', 'Personal', new.id)
  returning id into ws_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (ws_id, new.id, 'owner');

  insert into public.subscriptions (user_id, plan_code, status, provider, billing_interval)
  values (new.id, 'free', 'active', 'none', 'none');

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- Clients (web/mobile via anon key + user JWT) only ever see their own rows.
-- Billing, entitlements, ledger and audit are written by the API's service
-- role only; clients get read access to their own rows where useful.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.user_devices enable row level security;
alter table public.device_push_tokens enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.contacts enable row level security;
alter table public.contact_preferences enable row level security;
alter table public.contact_groups enable row level security;
alter table public.contact_group_members enable row level security;
alter table public.contact_import_batches enable row level security;
alter table public.contact_import_items enable row level security;
alter table public.contact_source_links enable row level security;
alter table public.recurrence_rules enable row level security;
alter table public.occasions enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.entitlements enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.audit_logs enable row level security;
alter table public.feature_flags enable row level security;
alter table public.sync_events enable row level security;

create policy profiles_self_select on public.profiles for select using (id = auth.uid());
create policy profiles_self_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy prefs_self_select on public.user_preferences for select using (user_id = auth.uid());
create policy prefs_self_update on public.user_preferences for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy devices_self_all on public.user_devices for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy push_tokens_self_all on public.device_push_tokens for all
  using (exists (select 1 from public.user_devices d where d.id = device_id and d.user_id = auth.uid()))
  with check (exists (select 1 from public.user_devices d where d.id = device_id and d.user_id = auth.uid()));

create policy workspaces_member_select on public.workspaces for select
  using (exists (select 1 from public.workspace_members m where m.workspace_id = workspaces.id and m.user_id = auth.uid()));
create policy workspace_members_self_select on public.workspace_members for select using (user_id = auth.uid());

-- Contact inserts are NOT granted to clients directly: creation goes through
-- the API so the account-level contact limit is enforced transactionally.
create policy contacts_owner_select on public.contacts for select using (owner_id = auth.uid());
create policy contacts_owner_update on public.contacts for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy contact_prefs_owner_all on public.contact_preferences for all
  using (exists (select 1 from public.contacts c where c.id = contact_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.contacts c where c.id = contact_id and c.owner_id = auth.uid()));

create policy groups_owner_all on public.contact_groups for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy group_members_owner_all on public.contact_group_members for all
  using (exists (select 1 from public.contact_groups g where g.id = group_id and g.owner_id = auth.uid()))
  with check (
    exists (select 1 from public.contact_groups g where g.id = group_id and g.owner_id = auth.uid())
    and exists (select 1 from public.contacts c where c.id = contact_id and c.owner_id = auth.uid())
  );

create policy import_batches_owner_select on public.contact_import_batches for select using (owner_id = auth.uid());
create policy import_items_owner_select on public.contact_import_items for select
  using (exists (select 1 from public.contact_import_batches b where b.id = batch_id and b.owner_id = auth.uid()));
create policy source_links_owner_select on public.contact_source_links for select
  using (exists (select 1 from public.contacts c where c.id = contact_id and c.owner_id = auth.uid()));

create policy recurrence_owner_select on public.recurrence_rules for select
  using (exists (select 1 from public.occasions o where o.recurrence_rule_id = recurrence_rules.id and o.owner_id = auth.uid()));
create policy occasions_owner_all on public.occasions for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy plans_public_select on public.subscription_plans for select using (active);
create policy subscriptions_self_select on public.subscriptions for select using (user_id = auth.uid());
create policy entitlements_self_select on public.entitlements for select using (user_id = auth.uid());
create policy ledger_self_select on public.credit_ledger for select using (user_id = auth.uid());
create policy flags_authenticated_select on public.feature_flags for select to authenticated using (true);
create policy sync_events_self_select on public.sync_events for select using (user_id = auth.uid());
-- audit_logs: no client policies — service role / audited admin tooling only.
