-- ============================================================================
-- LLUVIA — Phase 3: LLUVIA Journal (diary, moods, attachments, Private Vault)
-- ============================================================================
-- Two storage modes (spec §17):
--   * Standard entries: plaintext protected by RLS, TLS and encryption at rest.
--     NOT end-to-end encrypted.
--   * Vault entries: encrypted on the device before upload. The server stores
--     ciphertext and the person's *wrapped* key only; it cannot decrypt either.
-- ============================================================================

create type public.journal_entry_type as enum (
  'daily', 'personal', 'gratitude', 'dream', 'travel', 'relationship', 'achievement', 'reflection',
  'goals', 'private_letter', 'unsent_letter', 'future_letter', 'photo', 'voice'
);
create type public.mood_kind as enum (
  'happy', 'excited', 'calm', 'grateful', 'neutral', 'tired', 'stressed', 'sad', 'frustrated', 'custom'
);
create type public.attachment_kind as enum ('photo', 'audio', 'video', 'document');

-- ---------------------------------------------------------------------------
-- Notebooks ("multiple journals") and custom categories
-- ---------------------------------------------------------------------------
create table public.journals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  colour text check (colour ~ '^#[0-9A-Fa-f]{6}$'),
  is_default boolean not null default false,
  sort_order integer not null default 0,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index journals_owner_name_idx on public.journals (owner_id, lower(name)) where deleted_at is null;
create unique index journals_one_default_idx on public.journals (owner_id) where is_default and deleted_at is null;
create trigger journals_touch before update on public.journals for each row execute function public.touch_row();

create table public.journal_categories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index journal_categories_owner_name_idx on public.journal_categories (owner_id, lower(name));
create trigger journal_categories_touch before update on public.journal_categories
  for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Entries. The id is generated on the device so an entry written offline keeps
-- its identity when it syncs (creating it twice is a no-op, not a duplicate).
-- ---------------------------------------------------------------------------
create table public.journal_entries (
  id uuid primary key,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  journal_id uuid references public.journals (id) on delete set null,
  category_id uuid references public.journal_categories (id) on delete set null,
  entry_type public.journal_entry_type not null default 'daily',
  title text check (char_length(title) <= 200),
  -- Structured document (see apps/api/app/services/journal_doc.py). Never HTML.
  body jsonb,
  -- Plain text derived from body, for keyword search. Null for Vault entries.
  body_text text,
  word_count integer not null default 0 check (word_count >= 0),
  entry_date date not null,
  timezone text not null default 'Asia/Kolkata',
  tags text[] not null default '{}',
  is_favourite boolean not null default false,
  is_pinned boolean not null default false,
  -- Letters (spec §16.1, §16.3). Unsent letters are never sent.
  letter_recipient_contact_id uuid references public.contacts (id) on delete set null,
  letter_recipient_label text check (char_length(letter_recipient_label) <= 80),
  -- Letters to your future self: the API withholds the content until this
  -- moment. This is scheduled hiding, not a cryptographic time-lock.
  unlock_at timestamptz,
  exclude_from_resurfacing boolean not null default false,
  -- Entry-level AI access (spec §15, §17.4). Off unless the person turns it on.
  ai_allowed boolean not null default false,
  -- Private Vault: content, title, tags and category live inside the ciphertext.
  is_vault boolean not null default false,
  vault_ciphertext text,
  vault_nonce text,
  vault_key_id uuid,
  archived_at timestamptz,
  deleted_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint journal_entries_vault_shape check (
    (is_vault and vault_ciphertext is not null and vault_nonce is not null and vault_key_id is not null
       and title is null and body is null and body_text is null and category_id is null
       and cardinality(tags) = 0 and ai_allowed = false)
    or (not is_vault and vault_ciphertext is null and vault_nonce is null and vault_key_id is null)
  ),
  constraint journal_entries_tags_limit check (cardinality(tags) <= 30)
);
create index journal_entries_owner_date_idx on public.journal_entries (owner_id, entry_date desc)
  where deleted_at is null;
create index journal_entries_journal_idx on public.journal_entries (journal_id) where deleted_at is null;
create trigger journal_entries_touch before update on public.journal_entries
  for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Attachments. Files live in the private "journal-media" bucket and are only
-- reachable through short-lived signed URLs issued by the API. Vault
-- attachments are encrypted on the device and stored as opaque bytes.
-- ---------------------------------------------------------------------------
create table public.journal_attachments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  entry_id uuid not null references public.journal_entries (id) on delete cascade,
  kind public.attachment_kind not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  storage_path text not null,
  thumbnail_path text,
  thumbnail_size_bytes bigint not null default 0,
  width integer,
  height integer,
  duration_ms integer,
  is_encrypted boolean not null default false,
  encryption_nonce text,
  -- Voice diary: the person's own (editable) transcript.
  transcript text check (char_length(transcript) <= 20000),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint journal_attachments_encryption check (is_encrypted = (encryption_nonce is not null))
);
create index journal_attachments_entry_idx on public.journal_attachments (entry_id) where deleted_at is null;
create index journal_attachments_owner_idx on public.journal_attachments (owner_id) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Moods: self-reported only (spec §14). Never inferred.
-- ---------------------------------------------------------------------------
create table public.mood_records (
  id uuid primary key,                       -- device-generated, like entries
  owner_id uuid not null references public.profiles (id) on delete cascade,
  mood public.mood_kind not null,
  custom_label text check (char_length(custom_label) <= 40),
  intensity smallint check (intensity between 1 and 5),
  note text check (char_length(note) <= 500),
  recorded_at timestamptz not null,
  local_date date not null,
  entry_id uuid references public.journal_entries (id) on delete set null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint mood_records_custom_label check (mood <> 'custom' or custom_label is not null)
);
create index mood_records_owner_date_idx on public.mood_records (owner_id, local_date) where deleted_at is null;
create trigger mood_records_touch before update on public.mood_records
  for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Private Vault key material. Only *wrapped* keys are stored: the vault key is
-- encrypted on the device under (a) a key derived from the person's
-- passphrase and (b) their recovery code. Neither secret reaches the server.
-- ---------------------------------------------------------------------------
create table public.vault_keys (
  owner_id uuid primary key references public.profiles (id) on delete cascade,
  key_id uuid not null,
  algorithm text not null check (algorithm = 'xchacha20poly1305'),
  passphrase_kdf jsonb not null,
  wrapped_key_passphrase text not null,
  wrapped_key_passphrase_nonce text not null,
  recovery_kdf jsonb not null,
  wrapped_key_recovery text not null,
  wrapped_key_recovery_nonce text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger vault_keys_touch before update on public.vault_keys for each row execute function public.touch_row();

-- ---------------------------------------------------------------------------
-- Preferences: "On This Day" resurfacing (spec §16.2) and Vault auto-lock.
-- ---------------------------------------------------------------------------
alter table public.user_preferences
  add column on_this_day_enabled boolean not null default true,
  add column on_this_day_excluded_dates text[] not null default '{}',
  add column vault_auto_lock_minutes integer not null default 5 check (vault_auto_lock_minutes between 1 and 60);

-- ---------------------------------------------------------------------------
-- Row-Level Security: owner only. Writes that have quotas or validation
-- (attachments, Vault keys) go through the API, so clients may only read them.
-- ---------------------------------------------------------------------------
alter table public.journals enable row level security;
alter table public.journal_categories enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_attachments enable row level security;
alter table public.mood_records enable row level security;
alter table public.vault_keys enable row level security;

create policy journals_owner_all on public.journals for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy journal_categories_owner_all on public.journal_categories for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy journal_entries_owner_all on public.journal_entries for all
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and (journal_id is null
         or exists (select 1 from public.journals j where j.id = journal_id and j.owner_id = auth.uid()))
    and (category_id is null
         or exists (select 1 from public.journal_categories c where c.id = category_id and c.owner_id = auth.uid()))
    and (letter_recipient_contact_id is null
         or exists (select 1 from public.contacts c where c.id = letter_recipient_contact_id and c.owner_id = auth.uid()))
  );
create policy journal_attachments_owner_read on public.journal_attachments for select
  using (owner_id = auth.uid());
create policy mood_records_owner_all on public.mood_records for all
  using (owner_id = auth.uid())
  with check (
    owner_id = auth.uid()
    and (entry_id is null
         or exists (select 1 from public.journal_entries e where e.id = entry_id and e.owner_id = auth.uid()))
  );
create policy vault_keys_owner_read on public.vault_keys for select using (owner_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Storage: a private bucket. No client policies on storage.objects — files are
-- reachable only through signed URLs the API issues after an ownership check.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from pg_tables where schemaname = 'storage' and tablename = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('journal-media', 'journal-media', false, 52428800)
    on conflict (id) do nothing;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Realtime: other devices refresh when the diary changes (RLS-filtered).
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime
      add table public.journal_entries, public.mood_records, public.journals, public.journal_attachments;
  end if;
end;
$$;
