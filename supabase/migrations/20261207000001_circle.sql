-- ============================================================================
-- LLUVIA — Phase 2: LLUVIA Circle (relationships, imports, merging, occasions)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Profiles: country used as the default region for phone numbers written
-- without a country code. Null = derive from timezone (API) at read time.
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column country_code text check (country_code ~ '^[A-Z]{2}$');

-- ---------------------------------------------------------------------------
-- Contacts: merge trail. A merged-away contact is soft-deleted and points at
-- the contact it was merged into, so history is never silently lost.
-- ---------------------------------------------------------------------------
alter table public.contacts
  add column merged_into_id uuid references public.contacts (id) on delete set null;

-- ---------------------------------------------------------------------------
-- Occasions: recurrence lives on the row (yearly or one-time). recurrence_rules
-- stays for future custom RFC 5545 rules.
-- ---------------------------------------------------------------------------
alter table public.occasions
  add column recurrence public.recurrence_freq not null default 'yearly',
  add column feb29_policy public.feb29_policy not null default 'feb28',
  add column notes text check (char_length(notes) <= 2000);

update public.occasions o
   set recurrence = r.freq, feb29_policy = r.feb29_policy
  from public.recurrence_rules r
 where r.id = o.recurrence_rule_id;

alter table public.occasions
  add constraint occasions_recurrence_supported check (recurrence in ('yearly', 'none'));

create index occasions_contact_idx on public.occasions (contact_id) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Contact groups: versioned like every other synchronised record.
-- ---------------------------------------------------------------------------
alter table public.contact_groups
  add column version integer not null default 1,
  add column updated_at timestamptz not null default now();
create trigger contact_groups_touch before update on public.contact_groups
  for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- "These two are not the same person" — dismissed duplicate suggestions.
-- Stored as an ordered pair so each pair is recorded once.
-- ---------------------------------------------------------------------------
create table public.contact_duplicate_dismissals (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  contact_a uuid not null references public.contacts (id) on delete cascade,
  contact_b uuid not null references public.contacts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (contact_a, contact_b),
  check (contact_a < contact_b)
);
create index contact_duplicate_dismissals_owner_idx on public.contact_duplicate_dismissals (owner_id);

-- ---------------------------------------------------------------------------
-- Idempotency: replaying a create/import/merge with the same key returns the
-- original response instead of doing the work twice (flaky mobile networks).
-- ---------------------------------------------------------------------------
create table public.idempotency_keys (
  owner_id uuid not null references public.profiles (id) on delete cascade,
  key text not null check (char_length(key) between 8 and 128),
  endpoint text not null,
  response_status integer not null,
  response_body jsonb not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, key)
);

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
alter table public.contact_duplicate_dismissals enable row level security;
alter table public.idempotency_keys enable row level security;   -- API only: no client policies

create policy dismissals_owner_all on public.contact_duplicate_dismissals for all
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and exists (select 1 from public.contacts c where c.id = contact_a and c.owner_id = auth.uid())
    and exists (select 1 from public.contacts c where c.id = contact_b and c.owner_id = auth.uid())
  );

-- Tighten occasions: an occasion may only point at one of the owner's own contacts.
drop policy occasions_owner_all on public.occasions;
create policy occasions_owner_all on public.occasions for all
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and (contact_id is null
         or exists (select 1 from public.contacts c where c.id = contact_id and c.owner_id = auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- Realtime: clients subscribe to their own (RLS-filtered) changes to refresh
-- other open devices. Only on Supabase, where the publication exists.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime
      add table public.contacts, public.occasions, public.contact_groups, public.contact_group_members;
  end if;
end;
$$;
