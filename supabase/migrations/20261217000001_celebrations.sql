-- ============================================================================
-- LLUVIA — Migration 0006: Moments (surprise websites), voice greetings, digital gifts
-- (Phase 6, spec §22.2, §22.3, §23, §27)
--
-- * A surprise page is a structured, versioned JSON document of known component
--   types (no user-supplied HTML or code). The draft (`doc`) and what recipients
--   see (`published_doc`) are separate: editing never changes a live page until
--   the owner publishes again.
-- * Public access goes through the API only, by an unguessable `public_slug`.
--   Revoking a link replaces the slug; unpublishing hides the page. Optional
--   password (scrypt hash), unlock time and expiry are enforced by the API.
--   Nothing from contacts, the diary or memories is reachable from a public page
--   unless the owner copied it into the page.
-- * Recipients can leave messages and RSVPs without an account. Wall messages
--   are held until the owner approves them. Interaction counts are anonymous
--   daily totals, only when the owner turns them on, and never store IP addresses.
-- * Voice greetings are text-to-speech output, recordings or uploads. No voice
--   cloning. Music uploads require the owner to confirm they may share it.
-- * Digital gifts are virtual (flowers, gift boxes, greeting gifts). No money,
--   merchants or physical orders are involved (§27).
--
-- Clients get read access to their own rows; every write goes through the API.
-- ============================================================================

-- Media: photos placed on surprise pages and gifts, and audio (voice greetings, music).
alter table public.media_assets drop constraint media_assets_kind_check;
alter table public.media_assets add constraint media_assets_kind_check
  check (kind in ('card_image', 'celebration_image', 'audio'));
alter table public.media_assets add column duration_ms integer check (duration_ms is null or duration_ms >= 0);

-- ---------------------------------------------------------------------------
-- Moments: surprise websites (§23)
-- ---------------------------------------------------------------------------
create table public.surprise_pages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete set null,   -- private; never published
  title text not null check (char_length(title) between 1 and 80),
  template_key text not null check (char_length(template_key) <= 40),
  theme text not null default 'rose' check (theme in ('rose', 'midnight', 'pearl', 'gold')),
  doc jsonb not null check (octet_length(doc::text) <= 300000),
  published_doc jsonb check (published_doc is null or octet_length(published_doc::text) <= 300000),
  status text not null default 'draft' check (status in ('draft', 'published', 'unpublished')),
  public_slug text unique check (public_slug ~ '^[A-Za-z0-9_-]{16,40}$'),
  password_hash text,
  password_version integer not null default 0,
  unlock_at timestamptz,
  expires_at timestamptz,
  check (expires_at is null or unlock_at is null or expires_at > unlock_at),
  share_title text check (char_length(share_title) <= 80),
  share_description text check (char_length(share_description) <= 160),
  analytics_enabled boolean not null default false,
  published_at timestamptz,
  quota_counted_at timestamptz,         -- the month's allowance is used on first publish only
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index surprise_pages_owner_idx on public.surprise_pages (owner_id, updated_at desc) where deleted_at is null;
create trigger surprise_pages_touch before update on public.surprise_pages
  for each row execute function public.touch_row();

-- Messages and RSVPs left by people who open a page (no account needed).
create table public.surprise_contributions (
  id uuid primary key default gen_random_uuid(),
  page_id uuid not null references public.surprise_pages (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  component_id text not null check (char_length(component_id) <= 40),
  kind text not null check (kind in ('wall', 'rsvp')),
  name text not null check (char_length(name) between 1 and 60),
  message text not null default '' check (char_length(message) <= 500),
  rsvp_response text check (rsvp_response in ('yes', 'no', 'maybe')),
  guests integer check (guests between 0 and 20),
  -- wall: pending → approved | hidden (only approved messages are shown); rsvp: received (never shown)
  status text not null check (status in ('pending', 'approved', 'hidden', 'received')),
  check ((kind = 'rsvp') = (rsvp_response is not null)),
  created_at timestamptz not null default now()
);
create index surprise_contributions_page_idx on public.surprise_contributions (page_id, created_at desc);

-- Anonymous daily counts, kept only when the owner turns them on. No IPs, no cookies, no identifiers.
create table public.surprise_events (
  page_id uuid not null references public.surprise_pages (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('view', 'candles', 'gift_opened', 'quiz_completed', 'hunt_completed', 'finale')),
  count integer not null default 0 check (count >= 0),
  primary key (page_id, day, kind)
);

-- Fixed-window counters for public endpoints (password attempts, messages). Keys hold a salted hash,
-- never a raw IP. Pruned by the worker.
create table public.rate_limit_buckets (
  key text not null check (char_length(key) <= 200),
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (key, window_start)
);

-- ---------------------------------------------------------------------------
-- Voice greetings and audio (§22.2)
-- ---------------------------------------------------------------------------
create table public.voice_greetings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete set null,
  greeting_id uuid references public.greetings (id) on delete set null,
  kind text not null default 'voice' check (kind in ('voice', 'music')),
  source text not null check (source in ('tts', 'recording', 'upload')),
  title text not null check (char_length(title) between 1 and 80),
  text text check (char_length(text) <= 1500),               -- what was spoken (text-to-speech only)
  language text check (char_length(language) <= 10),
  voice text check (char_length(voice) <= 60),
  speaking_rate numeric(3, 2) check (speaking_rate between 0.5 and 1.5),
  asset_id uuid references public.media_assets (id) on delete set null,
  duration_ms integer check (duration_ms >= 0),
  provider text,
  rights_confirmed boolean not null default false,
  check (kind = 'voice' or rights_confirmed),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index voice_greetings_owner_idx on public.voice_greetings (owner_id, created_at desc) where deleted_at is null;
create trigger voice_greetings_touch before update on public.voice_greetings
  for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Digital gifts, wishlists and gift history (§27)
-- ---------------------------------------------------------------------------
create table public.digital_gifts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete set null,
  kind text not null check (kind in ('flowers', 'gift_box', 'greeting_gift')),
  style text not null check (char_length(style) <= 30),
  recipient_name text not null check (char_length(recipient_name) between 1 and 60),
  sender_name text not null check (char_length(sender_name) between 1 and 60),
  message text not null default '' check (char_length(message) <= 1000),
  photo_asset_id uuid references public.media_assets (id) on delete set null,
  voice_greeting_id uuid references public.voice_greetings (id) on delete set null,
  public_slug text unique check (public_slug ~ '^[A-Za-z0-9_-]{16,40}$'),
  reveal_at timestamptz,
  shared_at timestamptz,
  opened_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index digital_gifts_owner_idx on public.digital_gifts (owner_id, created_at desc) where deleted_at is null;
create trigger digital_gifts_touch before update on public.digital_gifts
  for each row execute function public.touch_row();

-- One list for ideas (a wishlist per person) and gifts already given (history).
create table public.gift_ideas (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  note text not null default '' check (char_length(note) <= 500),
  url text check (url ~ '^https://' and char_length(url) <= 500),
  price_band text check (price_band in ('under_500', '500_2000', '2000_5000', 'over_5000')),
  occasion text check (char_length(occasion) <= 40),
  status text not null default 'idea' check (status in ('idea', 'given')),
  given_on date,
  source text not null default 'manual' check (source in ('manual', 'suggestion', 'recommendation', 'digital_gift')),
  digital_gift_id uuid references public.digital_gifts (id) on delete set null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index gift_ideas_owner_idx on public.gift_ideas (owner_id, status, created_at desc);
create trigger gift_ideas_touch before update on public.gift_ideas for each row execute function public.touch_row();

-- Muse can now propose a surprise page draft (it is created only when the person approves).
alter table public.ai_actions drop constraint ai_actions_kind_check;
alter table public.ai_actions add constraint ai_actions_kind_check
  check (kind in ('create_reminder', 'greeting_reminder', 'cancel_scheduled', 'save_memory',
                  'create_journal_entry', 'create_surprise_page'));

-- ---------------------------------------------------------------------------
-- Plans (kept in step with services/plans.py). Surprise page limits already exist (Phase 1).
-- ---------------------------------------------------------------------------
update public.subscription_plans
  set limits = limits || '{"voice_tts_per_month": 0, "celebration_media": 30}'::jsonb,
      features = features || '{"virtual_gifts": false, "premium_templates": false, "gift_recommendations": false}'::jsonb
  where code = 'free';
update public.subscription_plans
  set limits = limits || '{"voice_tts_per_month": 30, "celebration_media": 300}'::jsonb,
      features = features || '{"virtual_gifts": true, "premium_templates": true, "gift_recommendations": true}'::jsonb
  where code = 'plus';

-- ---------------------------------------------------------------------------
-- Storage: private bucket for celebration photos and audio (served by short-lived signed URLs).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('celebration-media', 'celebration-media', false, 15728640)
    on conflict (id) do nothing;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row-Level Security: owners may read their own rows; writes go through the API.
-- ---------------------------------------------------------------------------
alter table public.surprise_pages enable row level security;
alter table public.surprise_contributions enable row level security;
alter table public.surprise_events enable row level security;
alter table public.rate_limit_buckets enable row level security;
alter table public.voice_greetings enable row level security;
alter table public.digital_gifts enable row level security;
alter table public.gift_ideas enable row level security;

create policy surprise_pages_owner_read on public.surprise_pages for select using (owner_id = auth.uid());
create policy surprise_contributions_owner_read on public.surprise_contributions
  for select using (owner_id = auth.uid());
create policy surprise_events_owner_read on public.surprise_events for select using (owner_id = auth.uid());
create policy voice_greetings_owner_read on public.voice_greetings for select using (owner_id = auth.uid());
create policy digital_gifts_owner_read on public.digital_gifts for select using (owner_id = auth.uid());
create policy gift_ideas_owner_read on public.gift_ideas for select using (owner_id = auth.uid());
-- rate_limit_buckets: no client policy (API only). Public pages are served by the API, never by RLS.
