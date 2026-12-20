-- ============================================================================
-- LLUVIA — Migration 0008: Advanced experiences (Phase 8, spec §16, §22.4, §24)
--
-- * Time capsules: letters, photos, voice, short video and chosen memories that
--   open on a future date — private (for yourself) or shared by link. Before the
--   opening time the API withholds the contents, including from the owner. This
--   is an access rule enforced by the server, NOT cryptographic time-locking, and
--   the UI says so.
-- * Together: invitation links that let chosen people add messages and photos
--   to a surprise page. Contributions wait for the owner's approval. Invite
--   tokens are stored only as hashes and can expire or be revoked.
-- * Relationship rituals: recurring relationship moments (weekly calls, monthly
--   thank-yous, yearly traditions) backed by Flow reminders. "Done" is recorded
--   without streaks or guilt.
-- * Life Replay and memory books: the person chooses the diary entries and
--   memories; Vault entries and sealed letters are never included. Books store
--   references, not copies, so deleting an entry removes it from every book.
-- * Media render jobs: template-based slideshow videos rendered asynchronously
--   with FFmpeg when the server has it, under a monthly quota.
-- ============================================================================

alter table public.media_assets drop constraint media_assets_kind_check;
alter table public.media_assets add constraint media_assets_kind_check
  check (kind in ('card_image', 'celebration_image', 'audio', 'video'));

-- Letters to your future self: remember when the "it's ready to open" notification went out.
alter table public.journal_entries add column unlock_notified_at timestamptz;

-- ---------------------------------------------------------------------------
-- Time capsules (§24)
-- ---------------------------------------------------------------------------
create table public.time_capsules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  audience text not null default 'private' check (audience in ('private', 'shared')),
  contact_id uuid references public.contacts (id) on delete set null,
  recipient_name text check (char_length(recipient_name) <= 60),
  sender_name text check (char_length(sender_name) <= 60),
  theme text not null default 'pearl' check (theme in ('rose', 'midnight', 'pearl', 'gold')),
  unlock_at timestamptz not null,
  timezone text not null default 'Asia/Kolkata',
  status text not null default 'draft' check (status in ('draft', 'sealed')),
  sealed_at timestamptz,
  public_slug text unique check (public_slug ~ '^[A-Za-z0-9_-]{16,40}$'),
  owner_notified_at timestamptz,
  opened_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (status = 'draft' or sealed_at is not null)
);
create index time_capsules_owner_idx on public.time_capsules (owner_id, unlock_at) where deleted_at is null;
create index time_capsules_due_idx on public.time_capsules (unlock_at) where status = 'sealed' and owner_notified_at is null;
create trigger time_capsules_touch before update on public.time_capsules for each row execute function public.touch_row();

create table public.time_capsule_items (
  id uuid primary key default gen_random_uuid(),
  capsule_id uuid not null references public.time_capsules (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('note', 'photo', 'audio', 'video', 'memory')),
  title text not null default '' check (char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 5000),   -- the letter/notes, or a memory copied in
  asset_id uuid references public.media_assets (id) on delete set null,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index time_capsule_items_capsule_idx on public.time_capsule_items (capsule_id, position);

-- ---------------------------------------------------------------------------
-- Together: invited contributors for surprise pages (§24)
-- ---------------------------------------------------------------------------
create table public.collaboration_invites (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.surprise_pages (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null unique,
  label text not null default '' check (char_length(label) <= 60),
  max_uses integer not null default 50 check (max_uses between 1 and 500),
  uses integer not null default 0,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index collaboration_invites_page_idx on public.collaboration_invites (page_id);

alter table public.surprise_contributions drop constraint surprise_contributions_kind_check;
alter table public.surprise_contributions add constraint surprise_contributions_kind_check
  check (kind in ('wall', 'rsvp', 'together'));
alter table public.surprise_contributions add column asset_id uuid references public.media_assets (id) on delete set null;
alter table public.surprise_contributions add column invite_id uuid references public.collaboration_invites (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Relationship rituals (§24)
-- ---------------------------------------------------------------------------
create table public.relationship_rituals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete cascade,
  kind text not null check (kind in ('call', 'message', 'visit', 'appreciation', 'tradition', 'custom')),
  title text not null check (char_length(title) between 1 and 120),
  note text not null default '' check (char_length(note) <= 500),
  job_id uuid references public.scheduled_jobs (id) on delete set null,
  active boolean not null default true,
  last_done_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index relationship_rituals_owner_idx on public.relationship_rituals (owner_id);
create trigger relationship_rituals_touch before update on public.relationship_rituals
  for each row execute function public.touch_row();

create table public.ritual_logs (
  id uuid primary key default gen_random_uuid(),
  ritual_id uuid not null references public.relationship_rituals (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  done_on date not null,
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index ritual_logs_ritual_idx on public.ritual_logs (ritual_id, done_on desc);

-- ---------------------------------------------------------------------------
-- Life Replay and memory books (§16.4, §16.6)
-- ---------------------------------------------------------------------------
create table public.life_replays (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  year integer not null check (year between 1900 and 2200),
  title text not null check (char_length(title) between 1 and 80),
  intro text not null default '' check (char_length(intro) <= 2000),
  entry_ids uuid[] not null default '{}',     -- chosen by the person; never Vault or sealed entries
  memory_ids uuid[] not null default '{}',
  narrative text not null default '' check (char_length(narrative) <= 6000),   -- generated, labelled as such
  narrative_provider text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, year)
);
create trigger life_replays_touch before update on public.life_replays for each row execute function public.touch_row();

create table public.memory_books (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  subtitle text not null default '' check (char_length(subtitle) <= 120),
  cover text not null default 'classic' check (cover in ('classic', 'floral', 'minimal', 'photo')),
  theme text not null default 'rose' check (theme in ('rose', 'midnight', 'pearl', 'gold')),
  layout text not null default 'single' check (layout in ('single', 'grid', 'scrapbook')),
  include_photos boolean not null default true,
  -- [{"title": "...", "entry_ids": ["..."], "memory_ids": ["..."]}]; references, never copies
  chapters jsonb not null default '[]'::jsonb check (octet_length(chapters::text) <= 200000),
  source text not null default 'manual' check (source in ('manual', 'life_replay', 'recap')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memory_books_owner_idx on public.memory_books (owner_id, updated_at desc);
create trigger memory_books_touch before update on public.memory_books for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Media render jobs (§22.4): slideshow videos rendered by a worker with FFmpeg.
-- ---------------------------------------------------------------------------
create table public.media_render_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null default 'slideshow' check (kind in ('slideshow')),
  title text not null default '' check (char_length(title) <= 80),
  input jsonb not null check (octet_length(input::text) <= 20000),
  status text not null default 'queued' check (status in ('queued', 'rendering', 'done', 'failed')),
  output_asset_id uuid references public.media_assets (id) on delete set null,
  error text check (char_length(error) <= 300),
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index media_render_jobs_queue_idx on public.media_render_jobs (status, created_at);
create trigger media_render_jobs_touch before update on public.media_render_jobs
  for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Plans (kept in step with services/plans.py)
-- ---------------------------------------------------------------------------
update public.subscription_plans
  set limits = limits || '{"time_capsules": 0, "memory_books": 1, "memory_book_entries": 20, "video_renders_per_month": 0, "together_invites": 0}'::jsonb
  where code = 'free';
update public.subscription_plans
  set limits = limits || '{"time_capsules": 50, "memory_books": 20, "memory_book_entries": 500, "video_renders_per_month": 5, "together_invites": 20}'::jsonb
  where code = 'plus';

-- ---------------------------------------------------------------------------
-- Row-Level Security: owners read their own rows; writes go through the API.
-- ---------------------------------------------------------------------------
alter table public.time_capsules enable row level security;
alter table public.time_capsule_items enable row level security;
alter table public.collaboration_invites enable row level security;
alter table public.relationship_rituals enable row level security;
alter table public.ritual_logs enable row level security;
alter table public.life_replays enable row level security;
alter table public.memory_books enable row level security;
alter table public.media_render_jobs enable row level security;

-- Capsules: the row (title, dates) is readable by its owner; items are NOT readable by clients at all, so a sealed
-- capsule's contents can only be fetched through the API, which withholds them until the opening time.
create policy time_capsules_owner_read on public.time_capsules for select using (owner_id = auth.uid());
create policy relationship_rituals_owner_read on public.relationship_rituals for select using (owner_id = auth.uid());
create policy ritual_logs_owner_read on public.ritual_logs for select using (owner_id = auth.uid());
create policy life_replays_owner_read on public.life_replays for select using (owner_id = auth.uid());
create policy memory_books_owner_read on public.memory_books for select using (owner_id = auth.uid());
create policy media_render_jobs_owner_read on public.media_render_jobs for select using (owner_id = auth.uid());
-- collaboration_invites (token hashes) and time_capsule_items: no client policy (API only).
