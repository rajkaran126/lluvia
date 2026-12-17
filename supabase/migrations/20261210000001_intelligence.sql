-- ============================================================================
-- LLUVIA — Migration 0005: Memories, relationship intelligence, Muse, Journal AI
-- (Phase 5, spec §15, §17.3, §18, §19, §20)
--
-- * Memories are kept apart from the Journal (§18). Every stored memory was
--   written or approved by its owner; nothing is inferred into this table
--   without the person's confirmation. `memory_sources` records where an
--   approved memory came from and when consent was given (Journal-to-Memories).
-- * Embeddings are stored as real[] and compared in the API, per person.
--   Diary entries are embedded only when the person allows AI for that entry,
--   Journal AI is on, and their plan includes it. Vault entries never are (§17.3).
--   (pgvector is the planned scale-up; see STATUS.md.)
-- * Muse conversations and the actions Muse proposes. Consequential actions are
--   stored as proposals and run only after the person approves them (§20).
-- * Reflections generated from authorised diary entries are stored separately
--   from the entries themselves and are labelled as generated (§15).
--
-- Every write goes through the API (plan checks, permissions, approval), so
-- clients get read access only.
-- ============================================================================

-- Global switch for using saved memories in AI (per contact: contacts.ai_context_allowed;
-- per memory: memories.ai_allowed; per request: the greeting's "use what I've saved" switch).
alter table public.user_preferences add column memory_ai_enabled boolean not null default true;

-- ---------------------------------------------------------------------------
-- Memories (§18)
-- ---------------------------------------------------------------------------
create table public.memories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_id uuid references public.contacts (id) on delete cascade,
  category text not null default 'other' check (category in (
    'shared_experience', 'conversation', 'favourite_activity', 'achievement', 'celebration', 'preference',
    'gift', 'milestone', 'fact', 'other')),
  title text not null check (char_length(title) between 1 and 120),
  body text not null default '' check (char_length(body) <= 2000),
  happened_on date,
  -- How it got here. Every row was written or approved by the owner.
  origin text not null default 'manual' check (origin in ('manual', 'journal', 'muse')),
  ai_allowed boolean not null default true,
  is_pinned boolean not null default false,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memories_owner_idx on public.memories (owner_id, updated_at desc);
create index memories_contact_idx on public.memories (contact_id);
create trigger memories_touch before update on public.memories for each row execute function public.touch_row();

-- Where an approved memory came from, and the consent behind it.
create table public.memory_sources (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.memories (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  source_type text not null check (source_type in ('journal_entry', 'muse_conversation')),
  source_id uuid,                      -- no FK: the memory may outlive its source (owner's choice)
  consented_at timestamptz not null default now(),
  source_deleted_at timestamptz,       -- the source was deleted and the owner kept this memory
  created_at timestamptz not null default now()
);
create index memory_sources_memory_idx on public.memory_sources (memory_id);
create index memory_sources_source_idx on public.memory_sources (owner_id, source_type, source_id);

create table public.memory_embeddings (
  memory_id uuid primary key references public.memories (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  model text not null,
  content_hash text not null,
  embedding real[] not null,
  created_at timestamptz not null default now()
);
create index memory_embeddings_owner_idx on public.memory_embeddings (owner_id);

-- Only entries the owner authorised for AI (never Vault entries).
create table public.journal_entry_embeddings (
  entry_id uuid primary key references public.journal_entries (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  model text not null,
  content_hash text not null,
  embedding real[] not null,
  created_at timestamptz not null default now()
);
create index journal_entry_embeddings_owner_idx on public.journal_entry_embeddings (owner_id);

-- Writing-style adaptation from examples the owner chose (§18).
create table public.writing_profiles (
  owner_id uuid primary key references public.profiles (id) on delete cascade,
  enabled boolean not null default false,
  examples jsonb not null default '[]'::jsonb check (jsonb_typeof(examples) = 'array' and jsonb_array_length(examples) <= 5),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger writing_profiles_touch before update on public.writing_profiles
  for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Muse (§20)
-- ---------------------------------------------------------------------------
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null default 'New conversation' check (char_length(title) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_conversations_owner_idx on public.ai_conversations (owner_id, updated_at desc);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content text not null default '' check (char_length(content) <= 8000),
  tool_name text,
  tool_payload jsonb,
  provider text,
  created_at timestamptz not null default now()
);
create index ai_messages_conversation_idx on public.ai_messages (conversation_id, created_at);

create table public.ai_actions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid references public.ai_conversations (id) on delete cascade,
  -- Muse never sends anything itself: a greeting becomes a reminder for the person to send it.
  kind text not null check (kind in ('create_reminder', 'greeting_reminder', 'cancel_scheduled', 'save_memory',
                                     'create_journal_entry')),
  summary text not null check (char_length(summary) <= 300),
  payload jsonb not null,
  status text not null default 'proposed' check (status in ('proposed', 'executed', 'rejected', 'failed', 'expired')),
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index ai_actions_owner_idx on public.ai_actions (owner_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Journal AI (§15)
-- ---------------------------------------------------------------------------
create table public.journal_reflections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('summary', 'reflection', 'gratitude', 'achievements', 'themes')),
  title text not null check (char_length(title) <= 120),
  period_start date,
  period_end date,
  entry_ids uuid[] not null default '{}',
  recorded jsonb not null default '[]'::jsonb,   -- what the entries say (with entry references)
  reflection text not null default '' check (char_length(reflection) <= 6000),  -- generated interpretation
  provider text not null,
  created_at timestamptz not null default now()
);
create index journal_reflections_owner_idx on public.journal_reflections (owner_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Plans (kept in step with services/plans.py)
-- ---------------------------------------------------------------------------
update public.subscription_plans
  set limits = limits || '{"memories": 100, "ai_assist_per_month": 0}'::jsonb,
      features = features || '{"advanced_memory": false, "writing_style": false}'::jsonb
  where code = 'free';
update public.subscription_plans
  set limits = limits || '{"memories": 2000, "ai_assist_per_month": 300}'::jsonb,
      features = features || '{"advanced_memory": true, "writing_style": true}'::jsonb
  where code = 'plus';

-- ---------------------------------------------------------------------------
-- Row-Level Security: owners may read their own rows; writes go through the API.
-- ---------------------------------------------------------------------------
alter table public.memories enable row level security;
alter table public.memory_sources enable row level security;
alter table public.memory_embeddings enable row level security;
alter table public.journal_entry_embeddings enable row level security;
alter table public.writing_profiles enable row level security;
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_actions enable row level security;
alter table public.journal_reflections enable row level security;

create policy memories_owner_read on public.memories for select using (owner_id = auth.uid());
create policy memory_sources_owner_read on public.memory_sources for select using (owner_id = auth.uid());
create policy writing_profiles_owner_read on public.writing_profiles for select using (owner_id = auth.uid());
create policy ai_conversations_owner_read on public.ai_conversations for select using (owner_id = auth.uid());
create policy ai_messages_owner_read on public.ai_messages for select using (owner_id = auth.uid());
create policy ai_actions_owner_read on public.ai_actions for select using (owner_id = auth.uid());
create policy journal_reflections_owner_read on public.journal_reflections for select using (owner_id = auth.uid());
-- memory_embeddings, journal_entry_embeddings: no client policies (API / service role only).
