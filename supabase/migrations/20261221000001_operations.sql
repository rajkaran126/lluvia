-- ============================================================================
-- LLUVIA — Migration 0009: Operations (Phase 9, spec §38, §39)
--
-- * Staff roles for the admin area. Roles are granted from the command line
--   (`python -m app.admin grant …`), never through the API, and every admin
--   action and every view of an account is written to the audit log.
-- * The admin area works on aggregates and account metadata only. It has no
--   endpoint that returns diary entries, Vault data, letters, moods, memories,
--   private media, AI conversations, greeting text or recipient addresses.
-- * Abuse reports for public links (surprise pages, gifts, time capsules,
--   Together invitations), with takedown that the owner can't undo themselves.
-- * Worker heartbeats so health checks and alerts can see a stalled worker.
-- ============================================================================

create table public.staff_roles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  role text not null check (role in ('support', 'admin')),
  granted_at timestamptz not null default now(),
  granted_by text not null default 'cli' check (char_length(granted_by) <= 120)
);

create table public.abuse_reports (
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('surprise_page', 'gift', 'capsule', 'together')),
  target_id uuid not null,
  owner_id uuid references public.profiles (id) on delete set null,
  reason text not null check (reason in ('harassment', 'hate', 'sexual', 'violence', 'spam', 'impersonation',
                                         'privacy', 'illegal', 'other')),
  details text not null default '' check (char_length(details) <= 1000),
  contact text check (char_length(contact) <= 200),     -- optional, only if the reporter wants a reply
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  resolution_note text check (char_length(resolution_note) <= 500),
  resolved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index abuse_reports_status_idx on public.abuse_reports (status, created_at desc);
create index abuse_reports_target_idx on public.abuse_reports (target_type, target_id);

alter table public.surprise_pages add column taken_down_at timestamptz;
alter table public.digital_gifts add column taken_down_at timestamptz;
alter table public.time_capsules add column taken_down_at timestamptz;

create table public.worker_heartbeats (
  worker text primary key check (char_length(worker) <= 120),
  version text not null,
  last_beat_at timestamptz not null default now(),
  last_job text,
  last_error_at timestamptz
);

-- Feature flags shown in the admin area.
insert into public.feature_flags (key, enabled, description) values
  ('public_reports', true, 'Let people report public surprise pages, gifts and time capsules'),
  ('maintenance_banner', false, 'Show a maintenance notice in the apps')
on conflict (key) do nothing;

-- Staff data is API-only: no client policies.
alter table public.staff_roles enable row level security;
alter table public.abuse_reports enable row level security;
alter table public.worker_heartbeats enable row level security;
