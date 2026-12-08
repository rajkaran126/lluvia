-- ============================================================================
-- LLUVIA — Migration 0004: Wishes, greeting cards, Flow scheduling, delivery
-- (Phase 4, spec §21, §22.1, §25, §26)
--
-- * Greetings and their version history. AI output is always editable before
--   anything is sent (§21).
-- * Greeting cards are stored as a small structured JSON document (not Fabric.js
--   JSON) so the web and mobile editors open the same card (§22.1).
-- * Flow: durable server-side schedules. Execution times are stored in UTC with
--   the original IANA timezone and wall-clock time (§25). One `deliveries` row per
--   occurrence (unique per job + planned time) makes execution idempotent;
--   `delivery_attempts` records every try.
-- * Communication: recipient consent for automated WhatsApp, address-level
--   opt-outs (unsubscribe, bounces, STOP replies), webhook de-duplication.
--
-- Every write goes through the API (quotas, plan checks, consent checks), so
-- clients only get read access — except marking their own notifications read.
-- ============================================================================

create type public.greeting_occasion as enum (
  'birthday', 'anniversary', 'wedding', 'festival', 'graduation', 'promotion', 'achievement', 'farewell',
  'congratulations', 'appreciation', 'apology', 'get_well', 'condolence', 'good_morning', 'good_night', 'custom'
);
create type public.greeting_tone as enum (
  'heartfelt', 'professional', 'humorous', 'emotional', 'poetic', 'casual', 'formal', 'minimal'
);
create type public.greeting_length as enum ('short', 'medium', 'long');
create type public.greeting_source as enum ('ai', 'template', 'manual');
create type public.greeting_change as enum (
  'generated', 'regenerated', 'translated', 'grammar', 'tone', 'manual', 'template', 'restored'
);
create type public.job_kind as enum (
  'occasion_reminder', 'journal_reminder', 'custom_reminder', 'greeting_reminder', 'greeting_delivery'
);
create type public.job_status as enum (
  'draft', 'approval_required', 'scheduled', 'queued', 'processing', 'submitted', 'delivered', 'failed',
  'cancelled', 'expired'
);
create type public.job_recurrence as enum ('none', 'daily', 'weekly', 'monthly', 'yearly');
create type public.delivery_channel as enum ('in_app', 'push', 'email', 'whatsapp');
create type public.delivery_status as enum (
  'queued', 'processing', 'submitted', 'delivered', 'failed', 'cancelled', 'expired'
);

-- ---------------------------------------------------------------------------
-- Greetings (§21)
-- ---------------------------------------------------------------------------
create table public.greetings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete set null,
  occasion_id uuid references public.occasions (id) on delete set null,
  occasion public.greeting_occasion not null default 'birthday',
  custom_occasion text check (char_length(custom_occasion) <= 60),
  language text not null default 'en'
    check (language in ('en', 'hi', 'kn', 'ta', 'te', 'ml', 'mr', 'bn', 'gu', 'pa', 'es')),
  tone public.greeting_tone not null default 'heartfelt',
  length public.greeting_length not null default 'medium',
  -- Personalisation controls: emotional intensity, humour, formality, personalisation (1–5),
  -- emoji preference, whether contact details may be used. Validated by the API.
  options jsonb not null default '{}',
  recipient_name text check (char_length(recipient_name) <= 120),
  body text not null default '' check (char_length(body) <= 4000),
  source public.greeting_source not null default 'manual',
  is_favourite boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index greetings_owner_idx on public.greetings (owner_id, updated_at desc) where deleted_at is null;
create index greetings_contact_idx on public.greetings (contact_id) where deleted_at is null;
create trigger greetings_touch before update on public.greetings for each row execute function public.touch_row();

create table public.greeting_versions (
  id uuid primary key default gen_random_uuid(),
  greeting_id uuid not null references public.greetings (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) <= 4000),
  change public.greeting_change not null,
  language text not null,
  tone public.greeting_tone,
  -- Which generator wrote it: 'gemini', 'groq', 'dev' (labelled sample text), or null for the person.
  provider text check (provider in ('gemini', 'groq', 'dev')),
  created_at timestamptz not null default now()
);
create index greeting_versions_greeting_idx on public.greeting_versions (greeting_id, created_at desc);

-- Personal templates. LLUVIA's own templates ship with the API (services/template_catalog.py).
create table public.templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('greeting', 'card')),
  title text not null check (char_length(title) between 1 and 80),
  occasion public.greeting_occasion,
  language text,
  tone public.greeting_tone,
  body text check (char_length(body) <= 4000),
  card_doc jsonb,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint templates_payload check (
    (kind = 'greeting' and body is not null and card_doc is null)
    or (kind = 'card' and card_doc is not null and body is null)
  )
);
create index templates_owner_idx on public.templates (owner_id, kind) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Greeting cards (§22.1)
-- ---------------------------------------------------------------------------
create table public.cards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  greeting_id uuid references public.greetings (id) on delete set null,
  title text not null default 'Untitled card' check (char_length(title) between 1 and 80),
  doc jsonb not null check (octet_length(doc::text) <= 300000),
  template_ref text check (char_length(template_ref) <= 80),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index cards_owner_idx on public.cards (owner_id, updated_at desc) where deleted_at is null;
create trigger cards_touch before update on public.cards for each row execute function public.touch_row();

-- Images placed on cards. Re-encoded on upload (metadata stripped), private bucket "card-media".
create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('card_image')),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  storage_path text not null,
  width integer,
  height integer,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index media_assets_owner_idx on public.media_assets (owner_id) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Flow: schedules (§25)
-- ---------------------------------------------------------------------------
create table public.scheduled_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind public.job_kind not null,
  status public.job_status not null default 'scheduled',
  title text not null check (char_length(title) between 1 and 120),
  note text check (char_length(note) <= 500),
  channel public.delivery_channel not null default 'in_app',
  greeting_id uuid references public.greetings (id) on delete set null,
  card_id uuid references public.cards (id) on delete set null,
  contact_id uuid references public.contacts (id) on delete set null,
  occasion_id uuid references public.occasions (id) on delete cascade,
  recipient_address text check (char_length(recipient_address) <= 320),
  -- Time handling: the wall-clock time and IANA zone the person chose; next_run_at is UTC.
  timezone text not null,
  local_time time not null default '09:00',
  start_date date not null,
  end_date date,
  recurrence public.job_recurrence not null default 'none',
  weekdays smallint[] not null default '{}',          -- ISO 1 (Mon) … 7 (Sun), weekly only
  feb29_policy public.feb29_policy not null default 'feb28',
  offsets_days integer[] not null default '{}',        -- occasion reminders: days before
  next_run_at timestamptz,
  next_occurrence_date date,
  requires_approval boolean not null default false,
  approved_at timestamptz,
  dedupe_key text check (char_length(dedupe_key) <= 120),
  -- Transactional claiming: a worker owns a job until locked_until; stalled leases expire.
  locked_until timestamptz,
  locked_by text,
  last_run_at timestamptz,
  last_error text check (char_length(last_error) <= 500),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  unique (owner_id, dedupe_key),
  constraint scheduled_jobs_weekdays check (weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  constraint scheduled_jobs_delivery_target check (
    kind <> 'greeting_delivery' or (greeting_id is not null and recipient_address is not null)
  )
);
create index scheduled_jobs_due_idx on public.scheduled_jobs (next_run_at)
  where status in ('scheduled', 'queued', 'processing');
create index scheduled_jobs_owner_idx on public.scheduled_jobs (owner_id, next_run_at);
create trigger scheduled_jobs_touch before update on public.scheduled_jobs
  for each row execute function public.touch_row();

-- One row per occurrence. The unique key is what stops a job running twice for the same time.
create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.scheduled_jobs (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  occurrence_at timestamptz not null,
  occurrence_date date,
  channel public.delivery_channel not null,
  status public.delivery_status not null default 'queued',
  -- Development adapters never send anything; their deliveries are marked simulated and never "delivered".
  simulated boolean not null default false,
  attempts integer not null default 0,
  next_attempt_at timestamptz,
  provider text,
  provider_message_id text,
  error_code text,
  error_message text check (char_length(error_message) <= 500),
  submitted_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_id, occurrence_at)
);
create unique index deliveries_provider_ref on public.deliveries (provider, provider_message_id)
  where provider_message_id is not null;
create index deliveries_owner_idx on public.deliveries (owner_id, created_at desc);
create index deliveries_retry_idx on public.deliveries (next_attempt_at) where status = 'queued';

create table public.delivery_attempts (
  id bigint generated always as identity primary key,
  delivery_id uuid not null references public.deliveries (id) on delete cascade,
  attempt_no integer not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  outcome text check (outcome in ('submitted', 'delivered', 'retry', 'failed', 'skipped')),
  provider text,
  error_code text,
  error_message text check (char_length(error_message) <= 500),
  unique (delivery_id, attempt_no)
);

-- In-app notification centre (§26.4). Diary content is never put in a notification.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('occasion_reminder', 'journal_reminder', 'custom_reminder',
                                     'greeting_reminder', 'approval_request', 'delivery_update')),
  title text not null check (char_length(title) <= 140),
  body text not null default '' check (char_length(body) <= 400),
  link text check (char_length(link) <= 300),
  job_id uuid references public.scheduled_jobs (id) on delete set null,
  delivery_id uuid references public.deliveries (id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_owner_idx on public.notifications (owner_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Communication (§26)
-- ---------------------------------------------------------------------------
-- Consent a recipient gave for automated messages from LLUVIA's business sender.
create table public.recipient_consents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete cascade,
  channel public.delivery_channel not null check (channel in ('whatsapp')),
  address text not null check (char_length(address) <= 32),     -- E.164
  status text not null default 'pending' check (status in ('pending', 'granted', 'declined', 'revoked')),
  token_hash text not null unique,                               -- sha256 of the link token
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  expires_at timestamptz not null,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  unique (owner_id, channel, address)
);
create trigger recipient_consents_touch before update on public.recipient_consents
  for each row execute function public.touch_row();

-- Address-level opt-outs (unsubscribe links, bounces, complaints, STOP replies). Applies to every
-- LLUVIA sender. Only a SHA-256 of the normalised address is kept.
create table public.channel_opt_outs (
  channel public.delivery_channel not null,
  address_hash text not null,
  source text not null check (source in ('unsubscribe_link', 'provider_bounce', 'provider_complaint',
                                         'inbound_stop', 'consent_page')),
  created_at timestamptz not null default now(),
  primary key (channel, address_hash)
);

-- Webhook de-duplication. Payloads are not stored (they contain recipients' addresses).
create table public.webhook_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_id text not null,
  event_type text not null,
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);

-- ---------------------------------------------------------------------------
-- Plans: automated deliveries (email / eligible WhatsApp) are a Plus feature with a monthly
-- allowance; card images have a per-account cap. Kept in step with services/plans.py.
-- ---------------------------------------------------------------------------
update public.subscription_plans
  set limits = limits || '{"deliveries_per_month": 0, "card_images": 50}'::jsonb
  where code = 'free';
update public.subscription_plans
  set limits = limits || '{"deliveries_per_month": 60, "card_images": 500}'::jsonb
  where code = 'plus';

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
alter table public.greetings enable row level security;
alter table public.greeting_versions enable row level security;
alter table public.templates enable row level security;
alter table public.cards enable row level security;
alter table public.media_assets enable row level security;
alter table public.scheduled_jobs enable row level security;
alter table public.deliveries enable row level security;
alter table public.delivery_attempts enable row level security;
alter table public.notifications enable row level security;
alter table public.recipient_consents enable row level security;
alter table public.channel_opt_outs enable row level security;
alter table public.webhook_events enable row level security;

create policy greetings_owner_read on public.greetings for select using (owner_id = auth.uid());
create policy greeting_versions_owner_read on public.greeting_versions for select using (owner_id = auth.uid());
create policy templates_owner_read on public.templates for select using (owner_id = auth.uid());
create policy cards_owner_read on public.cards for select using (owner_id = auth.uid());
create policy media_assets_owner_read on public.media_assets for select using (owner_id = auth.uid());
create policy scheduled_jobs_owner_read on public.scheduled_jobs for select using (owner_id = auth.uid());
create policy deliveries_owner_read on public.deliveries for select using (owner_id = auth.uid());
create policy delivery_attempts_owner_read on public.delivery_attempts for select
  using (exists (select 1 from public.deliveries d where d.id = delivery_id and d.owner_id = auth.uid()));
create policy notifications_owner_read on public.notifications for select using (owner_id = auth.uid());
create policy notifications_owner_mark_read on public.notifications for update
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy recipient_consents_owner_read on public.recipient_consents for select using (owner_id = auth.uid());
-- channel_opt_outs, webhook_events: no client policies (API / service role only).

-- Private bucket for card images.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('card-media', 'card-media', false, 10485760)
    on conflict (id) do nothing;
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime
      add table public.greetings, public.cards, public.scheduled_jobs, public.notifications;
  end if;
end;
$$;
