/**
 * Applies every Supabase migration (in order) plus the dev seed to an embedded Postgres
 * (PGlite) and checks the signup trigger, plan seed and Row-Level Security isolation.
 *
 * It is not a full Supabase: auth.users, auth.uid() and the anon/authenticated roles are
 * minimal stand-ins below. It catches SQL errors and RLS mistakes; it does not replace a
 * test against a real Supabase project.
 *
 *   pnpm db:check
 */
import { PGlite } from "@electric-sql/pglite";
import { citext } from "@electric-sql/pglite/contrib/citext";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase");
const migrations = readdirSync(join(root, "migrations")).filter((f) => f.endsWith(".sql")).sort();
const seedPath = join(root, "seed", "seed.sql");
const db = await PGlite.create({ extensions: { citext, pgcrypto } });

// Minimal stand-in for the objects Supabase provides.
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    instance_id uuid, id uuid primary key, aud text, role text, email text, encrypted_password text,
    email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb,
    created_at timestamptz, updated_at timestamptz, confirmation_token text, recovery_token text,
    email_change_token_new text, email_change text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`);

const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) process.exitCode = 1; };

for (const file of migrations) {
  await db.exec(readFileSync(join(root, "migrations", file), "utf8"));
  ok(true, `migration ${file}`);
}
await db.exec(readFileSync(seedPath, "utf8"));
ok(true, "seed applied");

const demo = "00000000-0000-4000-8000-00000000d3e0";
const other = "11111111-1111-4111-8111-111111111111";
await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'other@lluvia.test', '{"display_name":"Other"}')`, [other]);

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
ok((await one("select count(*)::int n from public.profiles where id = $1", [other])).n === 1, "signup trigger created profile");
ok((await one("select count(*)::int n from public.user_preferences where user_id = $1 and journal_ai_enabled = false", [other])).n === 1, "journal AI defaults OFF");
ok((await one("select count(*)::int n from public.workspace_members where user_id = $1 and role = 'owner'", [other])).n === 1, "personal workspace + owner membership");
ok((await one("select plan_code from public.subscriptions where user_id = $1", [other])).plan_code === "free", "new user starts on Free");
ok((await one("select count(*)::int n from public.subscription_plans")).n === 2, "exactly two plans");
const plus = await one("select monthly_price_paise m, annual_price_paise y from public.subscription_plans where code = 'plus'");
ok(plus.m === 4900 && plus.y === 49900, "Plus = ₹49/month, ₹499/year");
ok((await one("select count(*)::int n from public.feature_flags where enabled and key <> 'public_reports'")).n === 0, "every unfinished feature is off (only abuse reporting is on)");

async function as(userId, fn) {
  await db.exec("begin");
  await db.exec("set local role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
  try { return await fn(); } finally { await db.exec("rollback"); }
}

ok(await as(demo, async () => (await one("select count(*)::int n from public.contacts")).n) === 4, "RLS: demo sees own 4 contacts");
ok(await as(other, async () => (await one("select count(*)::int n from public.contacts")).n) === 0, "RLS: other user sees 0 of demo's contacts");
ok(await as(other, async () => (await one("select count(*)::int n from public.occasions")).n) === 0, "RLS: other user sees 0 of demo's occasions");
ok(await as(other, async () => (await one("select count(*)::int n from public.profiles")).n) === 1, "RLS: profiles limited to self");
ok(await as(other, async () => (await one("select count(*)::int n from public.audit_logs")).n) === 0, "RLS: audit_logs not readable by clients");
ok(await as(other, async () => (await one("select count(*)::int n from public.recurrence_rules")).n) === 0, "RLS: recurrence rules only via own occasions");

let blocked = false;
try {
  await as(other, () => db.query(`insert into public.contacts (owner_id, first_name, display_name) values ($1, 'X', 'X')`, [other]));
} catch { blocked = true; }
ok(blocked, "RLS: clients cannot insert contacts directly (API enforces plan limits)");

const upd = await as(other, async () => (await db.query(`update public.subscriptions set plan_code = 'plus' where user_id = $1`, [other])).affectedRows);
ok(!upd, "RLS: clients cannot upgrade their own subscription");
const stolen = await as(other, async () => (await db.query(`update public.contacts set display_name = 'pwned'`)).affectedRows);
ok(!stolen, "RLS: cannot update another user's contacts");

const v = await one("select version, updated_at from public.profiles where id = $1", [other]);
await db.query("update public.profiles set display_name = 'Renamed' where id = $1", [other]);
const v2 = await one("select version, updated_at from public.profiles where id = $1", [other]);
ok(v2.version === v.version + 1, "touch_row trigger bumps version");

// ---- Phase 2: Circle -------------------------------------------------------
const throws = async (fn) => { try { await fn(); return false; } catch { return true; } };
const demoContact = (await one("select id from public.contacts where owner_id = $1 limit 1", [demo])).id;
const otherOwnContact = (await one(
  `insert into public.contacts (owner_id, display_name) values ($1, 'Other''s friend') returning id`, [other])).id;

ok((await one("select count(*)::int n from public.occasions where recurrence = 'yearly'")).n === 4,
  "existing occasions migrated to recurrence = yearly");
ok(await throws(() => db.query(
  `insert into public.occasions (owner_id, kind, title, occasion_date, recurrence) values ($1, 'custom', 'x', '2027-01-01', 'weekly')`,
  [demo])), "occasions only allow yearly or one-time recurrence");
ok(await as(demo, async () => (await one("select count(*)::int n from public.contact_groups")).n) === 1,
  "RLS: demo sees own group");
ok(await as(other, async () => (await one("select count(*)::int n from public.contact_group_members")).n) === 0,
  "RLS: other user sees none of demo's group members");
ok(await as(other, () => throws(() => db.query(
  `insert into public.occasions (owner_id, contact_id, kind, title, occasion_date) values ($1, $2, 'birthday', 'x', '2000-01-01')`,
  [other, demoContact]))), "RLS: cannot attach an occasion to someone else's contact");
ok(!(await as(other, () => throws(() => db.query(
  `insert into public.occasions (owner_id, contact_id, kind, title, occasion_date) values ($1, $2, 'birthday', 'x', '2000-01-01')`,
  [other, otherOwnContact])))), "RLS: can attach an occasion to own contact");
ok(await as(other, () => throws(() => db.query(
  `insert into public.contact_duplicate_dismissals (owner_id, contact_a, contact_b) values ($1, $2, $3)`,
  [other, ...[demoContact, otherOwnContact].sort()]))), "RLS: cannot dismiss a duplicate pair involving others' contacts");
await db.query(`insert into public.idempotency_keys (owner_id, key, endpoint, response_status, response_body)
  values ($1, 'secret-key-1', 'x', 200, '{}')`, [other]);
ok(await as(other, async () => (await one("select count(*)::int n from public.idempotency_keys")).n) === 0,
  "RLS: idempotency records are API-only");
ok(await as(other, async () => (await one("select count(*)::int n from public.contact_import_batches")).n) === 0,
  "RLS: import history is private");
const g = await one("select id, version from public.contact_groups where owner_id = $1", [demo]);
await db.query("update public.contact_groups set name = 'Family ♡' where id = $1", [g.id]);
ok((await one("select version from public.contact_groups where id = $1", [g.id])).version === g.version + 1,
  "contact_groups are versioned for sync");

// ---- Phase 3: Journal ------------------------------------------------------
const demoJournal = (await one(
  `insert into public.journals (owner_id, name, is_default) values ($1, 'My Journal', true) returning id`, [demo])).id;
const entryId = "22222222-2222-4222-8222-222222222222";
await db.query(`insert into public.journal_entries (id, owner_id, journal_id, title, body, body_text, entry_date)
  values ($1, $2, $3, 'Private', '{"type":"doc","content":[]}', 'secret words', '2026-12-01')`, [entryId, demo, demoJournal]);
await db.query(`insert into public.mood_records (id, owner_id, mood, recorded_at, local_date)
  values (gen_random_uuid(), $1, 'calm', now(), '2026-12-01')`, [demo]);
await db.query(`insert into public.journal_attachments (owner_id, entry_id, kind, mime_type, size_bytes, storage_path)
  values ($1, $2, 'photo', 'image/jpeg', 10, 'x/y.jpg')`, [demo, entryId]);
await db.query(`insert into public.vault_keys (owner_id, key_id, algorithm, passphrase_kdf, wrapped_key_passphrase,
  wrapped_key_passphrase_nonce, recovery_kdf, wrapped_key_recovery, wrapped_key_recovery_nonce)
  values ($1, gen_random_uuid(), 'xchacha20poly1305', '{}', 'w', 'n', '{}', 'w', 'n')`, [demo]);

ok(await as(demo, async () => (await one("select count(*)::int n from public.journal_entries")).n) === 1,
  "RLS: demo sees own diary entry");
for (const t of ["journal_entries", "journals", "mood_records", "journal_attachments", "vault_keys"]) {
  ok(await as(other, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 0,
    `RLS: other user sees none of demo's ${t}`);
}
ok(await as(other, async () => !(await db.query(`update public.journal_entries set title = 'pwned'`)).affectedRows),
  "RLS: cannot edit someone else's diary");
ok(await as(other, () => throws(() => db.query(
  `insert into public.journal_entries (id, owner_id, journal_id, entry_date) values (gen_random_uuid(), $1, $2, '2026-12-01')`,
  [other, demoJournal]))), "RLS: cannot file an entry into someone else's journal");
ok(await as(other, () => throws(() => db.query(
  `insert into public.journal_entries (id, owner_id, entry_type, letter_recipient_contact_id, entry_date)
   values (gen_random_uuid(), $1, 'unsent_letter', $2, '2026-12-01')`, [other, demoContact]))),
  "RLS: a letter cannot name someone else's contact");
ok(await as(other, () => throws(() => db.query(
  `insert into public.mood_records (id, owner_id, mood, recorded_at, local_date, entry_id)
   values (gen_random_uuid(), $1, 'happy', now(), '2026-12-01', $2)`, [other, entryId]))),
  "RLS: a mood cannot link to someone else's entry");
ok(!(await as(other, () => throws(() => db.query(
  `insert into public.journal_entries (id, owner_id, entry_date, body_text) values (gen_random_uuid(), $1, '2026-12-01', 'mine')`,
  [other])))), "RLS: can write an entry of one's own");
ok(await as(demo, () => throws(() => db.query(
  `insert into public.journal_attachments (owner_id, entry_id, kind, mime_type, size_bytes, storage_path)
   values ($1, $2, 'photo', 'image/jpeg', 1, 'a')`, [demo, entryId]))),
  "RLS: attachments are written only by the API (quota + processing)");
ok(await as(demo, async () => !(await db.query(`update public.vault_keys set wrapped_key_passphrase = 'x'`)).affectedRows),
  "RLS: Vault keys are changed only through the API");
ok(await throws(() => db.query(
  `insert into public.journal_entries (id, owner_id, entry_date, is_vault, vault_ciphertext, vault_nonce, vault_key_id, title)
   values (gen_random_uuid(), $1, '2026-12-01', true, 'c', 'n', gen_random_uuid(), 'leaked title')`, [demo])),
  "Vault entries cannot carry a plaintext title");
ok(await throws(() => db.query(
  `insert into public.journal_entries (id, owner_id, entry_date, is_vault, vault_ciphertext, vault_nonce, vault_key_id, ai_allowed)
   values (gen_random_uuid(), $1, '2026-12-01', true, 'c', 'n', gen_random_uuid(), true)`, [demo])),
  "Vault entries can never be opened to AI");
ok(!(await throws(() => db.query(
  `insert into public.journal_entries (id, owner_id, entry_date, is_vault, vault_ciphertext, vault_nonce, vault_key_id)
   values (gen_random_uuid(), $1, '2026-12-01', true, 'c', 'n', gen_random_uuid())`, [demo]))),
  "Vault entry holding only ciphertext is accepted");
ok((await one("select ai_allowed from public.journal_entries where id = $1", [entryId])).ai_allowed === false,
  "entry-level AI access defaults OFF");
ok(await throws(() => db.query(
  `insert into public.mood_records (id, owner_id, mood, recorded_at, local_date) values (gen_random_uuid(), $1, 'custom', now(), '2026-12-01')`,
  [demo])), "a custom mood needs a label");
const e = await one("select version from public.journal_entries where id = $1", [entryId]);
await db.query("update public.journal_entries set title = 'Edited' where id = $1", [entryId]);
ok((await one("select version from public.journal_entries where id = $1", [entryId])).version === e.version + 1,
  "journal entries are versioned for sync");

// ---- Phase 4: Wishes, cards, Flow -----------------------------------------
const limits = await one("select limits from public.subscription_plans where code = 'plus'");
ok(limits.limits.deliveries_per_month === 60 && limits.limits.contacts === 100, "Plus gains a delivery allowance, keeps other limits");
ok((await one("select limits from public.subscription_plans where code = 'free'")).limits.deliveries_per_month === 0,
  "Free has no automated deliveries");
const greetingId = (await one(`insert into public.greetings (owner_id, body) values ($1, 'Happy birthday') returning id`, [demo])).id;
await db.query(`insert into public.greeting_versions (greeting_id, owner_id, body, change, language) values ($1, $2, 'Happy birthday', 'manual', 'en')`,
  [greetingId, demo]);
const cardId = (await one(`insert into public.cards (owner_id, doc) values ($1, '{"version":1}') returning id`, [demo])).id;
const jobId = (await one(`insert into public.scheduled_jobs (owner_id, kind, title, timezone, start_date, next_run_at)
  values ($1, 'custom_reminder', 'Call Amma', 'Asia/Kolkata', '2027-01-01', now()) returning id`, [demo])).id;
const deliveryId = (await one(`insert into public.deliveries (job_id, owner_id, occurrence_at, channel)
  values ($1, $2, '2027-01-01 03:30+00', 'in_app') returning id`, [jobId, demo])).id;
await db.query(`insert into public.delivery_attempts (delivery_id, attempt_no) values ($1, 1)`, [deliveryId]);
const noteId = (await one(`insert into public.notifications (owner_id, kind, title) values ($1, 'custom_reminder', 'Call Amma') returning id`, [demo])).id;
await db.query(`insert into public.recipient_consents (owner_id, channel, address, token_hash, expires_at)
  values ($1, 'whatsapp', '+919800000001', 'abc', now() + interval '30 days')`, [demo]);
await db.query(`insert into public.channel_opt_outs (channel, address_hash, source) values ('email', 'h', 'unsubscribe_link')`);
await db.query(`insert into public.webhook_events (provider, event_id, event_type) values ('resend', 'evt_1', 'email.delivered')`);

for (const t of ["greetings", "greeting_versions", "cards", "scheduled_jobs", "deliveries", "delivery_attempts",
  "notifications", "recipient_consents", "templates", "media_assets"]) {
  ok(await as(other, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 0,
    `RLS: other user sees none of demo's ${t}`);
}
ok(await as(demo, async () => (await one("select count(*)::int n from public.scheduled_jobs")).n) === 1, "RLS: demo sees own schedule");
ok(await as(demo, async () => (await one("select count(*)::int n from public.delivery_attempts")).n) === 1,
  "RLS: delivery attempts visible through own delivery");
for (const t of ["channel_opt_outs", "webhook_events"]) {
  ok(await as(demo, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 0, `RLS: ${t} are API-only`);
}
ok(await as(demo, () => throws(() => db.query(
  `insert into public.greetings (owner_id, body) values ($1, 'x')`, [demo]))), "RLS: greetings are written only by the API (AI quota)");
ok(await as(demo, () => throws(() => db.query(
  `insert into public.scheduled_jobs (owner_id, kind, title, timezone, start_date) values ($1, 'custom_reminder', 'x', 'UTC', '2027-01-01')`,
  [demo]))), "RLS: schedules are created only by the API (plan, consent checks)");
ok(await as(demo, async () => !(await db.query(`update public.scheduled_jobs set status = 'delivered'`)).affectedRows),
  "RLS: clients can't change a schedule's state");
ok(await as(demo, async () => (await db.query(`update public.notifications set read_at = now() where id = $1`, [noteId])).affectedRows === 1),
  "RLS: you can mark your own notification read");
ok(await as(other, async () => !(await db.query(`update public.notifications set read_at = now()`)).affectedRows),
  "RLS: nobody else can touch your notifications");
ok(await throws(() => db.query(`insert into public.deliveries (job_id, owner_id, occurrence_at, channel)
  values ($1, $2, '2027-01-01 03:30+00', 'in_app')`, [jobId, demo])), "one delivery per job occurrence (no double sends)");
ok(await throws(() => db.query(`insert into public.scheduled_jobs (owner_id, kind, title, timezone, start_date)
  values ($1, 'greeting_delivery', 'x', 'UTC', '2027-01-01')`, [demo])), "a scheduled greeting needs a greeting and a recipient");
ok(await throws(() => db.query(`insert into public.scheduled_jobs (owner_id, kind, title, timezone, start_date, weekdays)
  values ($1, 'custom_reminder', 'x', 'UTC', '2027-01-01', '{8}')`, [demo])), "weekdays are ISO 1–7");
ok(await throws(() => db.query(`insert into public.greetings (owner_id, language) values ($1, 'xx')`, [demo])),
  "greetings only in supported languages");
ok(await throws(() => db.query(`insert into public.templates (owner_id, kind, title, body, card_doc) values ($1, 'greeting', 't', 'b', '{}')`,
  [demo])), "a template is either a greeting or a card");
ok(await throws(() => db.query(`insert into public.notifications (owner_id, kind, title) values ($1, 'marketing', 'Buy now')`, [demo])),
  "notifications are only the defined kinds (no marketing)");
const cv = await one("select version from public.cards where id = $1", [cardId]);
await db.query("update public.cards set title = 'For Amma' where id = $1", [cardId]);
ok((await one("select version from public.cards where id = $1", [cardId])).version === cv.version + 1, "cards are versioned for sync");

// ---- Phase 5: Memories, Muse, Journal AI ------------------------------------
ok((await one("select memory_ai_enabled from public.user_preferences where user_id = $1", [other])).memory_ai_enabled === true,
  "memory AI switch exists (on by default; per-contact and per-memory switches still apply)");
const memId = (await one(`insert into public.memories (owner_id, contact_id, category, title, body)
  values ($1, $2, 'shared_experience', 'Goa trip', 'We watched the sunset') returning id`, [demo, demoContact])).id;
await db.query(`insert into public.memory_sources (memory_id, owner_id, source_type, source_id) values ($1, $2, 'journal_entry', $3)`,
  [memId, demo, entryId]);
await db.query(`insert into public.memory_embeddings (memory_id, owner_id, model, content_hash, embedding)
  values ($1, $2, 'dev-hash', 'h', '{0.1,0.2}')`, [memId, demo]);
await db.query(`insert into public.journal_entry_embeddings (entry_id, owner_id, model, content_hash, embedding)
  values ($1, $2, 'dev-hash', 'h', '{0.1,0.2}')`, [entryId, demo]);
const conv = (await one(`insert into public.ai_conversations (owner_id) values ($1) returning id`, [demo])).id;
await db.query(`insert into public.ai_messages (conversation_id, owner_id, role, content) values ($1, $2, 'user', 'hi')`, [conv, demo]);
await db.query(`insert into public.ai_actions (owner_id, conversation_id, kind, summary, payload)
  values ($1, $2, 'create_reminder', 'Remind me', '{}')`, [demo, conv]);
await db.query(`insert into public.journal_reflections (owner_id, kind, title, provider) values ($1, 'summary', 'S', 'dev')`, [demo]);
await db.query(`insert into public.writing_profiles (owner_id, examples) values ($1, '[{"text":"Hi"}]')`, [demo]);
for (const t of ["memories", "memory_sources", "ai_conversations", "ai_messages", "ai_actions", "journal_reflections", "writing_profiles"]) {
  ok(await as(other, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 0, `RLS: other user sees none of demo's ${t}`);
  ok(await as(demo, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 1, `RLS: demo sees own ${t}`);
}
for (const t of ["memory_embeddings", "journal_entry_embeddings"]) {
  ok(await as(demo, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 0, `RLS: ${t} are API-only`);
}
ok(await as(demo, () => throws(() => db.query(`insert into public.memories (owner_id, title) values ($1, 'x')`, [demo]))),
  "RLS: clients cannot write memories directly (API enforces limits and consent)");
ok(await as(demo, async () => !(await db.query(`update public.ai_actions set status = 'executed'`)).affectedRows),
  "RLS: clients cannot approve Muse actions directly");
ok(await throws(() => db.query(`insert into public.memories (owner_id, category, title) values ($1, 'diagnosis', 'x')`, [demo])),
  "memory categories are a fixed list");
ok(await throws(() => db.query(`insert into public.writing_profiles (owner_id, examples) values ($1, '[1,2,3,4,5,6]')`, [other])),
  "writing style keeps at most 5 examples");
const mv = await one("select version from public.memories where id = $1", [memId]);
await db.query("update public.memories set title = 'Goa sunset' where id = $1", [memId]);
ok((await one("select version from public.memories where id = $1", [memId])).version === mv.version + 1, "memories are versioned for sync");
await db.query("delete from public.memories where id = $1", [memId]);
ok((await one("select count(*)::int n from public.memory_embeddings where memory_id = $1", [memId])).n === 0,
  "deleting a memory deletes its embedding");
const pl = await one("select limits, features from public.subscription_plans where code = 'plus'");
const fr = await one("select limits, features from public.subscription_plans where code = 'free'");
ok(pl.limits.memories === 2000 && pl.features.muse === true && pl.features.advanced_memory === true, "Plus: 2,000 memories, Muse, advanced memory");
ok(fr.limits.memories === 100 && fr.features.muse === false && fr.limits.ai_assist_per_month === 0, "Free: 100 memories, no Muse");

// ---- Phase 6: Moments, voice greetings, digital gifts -----------------------
const pageId = (await one(`insert into public.surprise_pages (owner_id, contact_id, title, template_key, doc, status, public_slug)
  values ($1, $2, 'Birthday', 'birthday-classic', '{"version":1,"components":[]}', 'published', 'abcdefghijklmnop1234') returning id`,
  [demo, demoContact])).id;
await db.query(`insert into public.surprise_contributions (page_id, owner_id, component_id, kind, name, message, status)
  values ($1, $2, 'c1', 'wall', 'Asha', 'Happy birthday!', 'pending')`, [pageId, demo]);
await db.query(`insert into public.surprise_events (page_id, owner_id, day, kind, count) values ($1, $2, current_date, 'view', 3)`, [pageId, demo]);
const assetId = (await one(`insert into public.media_assets (owner_id, kind, mime_type, size_bytes, storage_path, duration_ms)
  values ($1, 'audio', 'audio/mpeg', 100, 'x/y', 1200) returning id`, [demo])).id;
const clipId = (await one(`insert into public.voice_greetings (owner_id, source, title, asset_id) values ($1, 'recording', 'Hi', $2) returning id`,
  [demo, assetId])).id;
const giftId = (await one(`insert into public.digital_gifts (owner_id, kind, style, recipient_name, sender_name, voice_greeting_id)
  values ($1, 'flowers', 'roses', 'Asha', 'Me', $2) returning id`, [demo, clipId])).id;
await db.query(`insert into public.gift_ideas (owner_id, contact_id, title, status, source, digital_gift_id)
  values ($1, $2, 'Flowers', 'given', 'digital_gift', $3)`, [demo, demoContact, giftId]);
await db.query(`insert into public.rate_limit_buckets (key, window_start, count) values ('k', now(), 1)`);
for (const t of ["surprise_pages", "surprise_contributions", "surprise_events", "voice_greetings", "digital_gifts", "gift_ideas"]) {
  ok(await as(other, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 0, `RLS: other user sees none of demo's ${t}`);
  ok(await as(demo, async () => (await one(`select count(*)::int n from public.${t}`)).n) >= 1, `RLS: demo sees own ${t}`);
}
ok(await as(demo, async () => (await one("select count(*)::int n from public.rate_limit_buckets")).n) === 0,
  "RLS: rate-limit counters are API-only");
ok(await as(other, async () => (await one("select count(*)::int n from public.surprise_pages where public_slug = 'abcdefghijklmnop1234'")).n) === 0,
  "RLS: a published page isn't readable from the database by others (public pages are served by the API)");
ok(await as(demo, () => throws(() => db.query(`update public.surprise_pages set status = 'draft'`))) ||
  await as(demo, async () => !(await db.query(`update public.surprise_pages set status = 'draft'`)).affectedRows),
  "RLS: clients cannot publish or change pages directly");
ok(await throws(() => db.query(`insert into public.surprise_pages (owner_id, title, template_key, doc, public_slug)
  values ($1, 'x', 't', '{}', 'short')`, [demo])), "public links are long random slugs");
ok(await throws(() => db.query(`insert into public.surprise_pages (owner_id, title, template_key, doc, theme)
  values ($1, 'x', 't', '{}', 'neon')`, [demo])), "themes are a fixed list");
ok(await throws(() => db.query(`insert into public.surprise_pages (owner_id, title, template_key, doc, unlock_at, expires_at)
  values ($1, 'x', 't', '{}', now() + interval '2 days', now() + interval '1 day')`, [demo])), "a page must open before it expires");
ok(await throws(() => db.query(`insert into public.surprise_contributions (page_id, owner_id, component_id, kind, name, status)
  values ($1, $2, 'c', 'rsvp', 'A', 'received')`, [pageId, demo])), "an RSVP needs an answer");
ok(await throws(() => db.query(`insert into public.voice_greetings (owner_id, kind, source, title) values ($1, 'music', 'upload', 'Song')`, [demo])),
  "music needs the owner to confirm they may share it");
ok(await throws(() => db.query(`insert into public.gift_ideas (owner_id, title, url) values ($1, 'x', 'http://example.com')`, [demo])),
  "gift idea links must be https");
ok(await throws(() => db.query(`insert into public.digital_gifts (owner_id, kind, style, recipient_name, sender_name)
  values ($1, 'cash', 'x', 'A', 'B')`, [demo])), "digital gifts are virtual kinds only (no money)");
ok(await throws(() => db.query(`insert into public.media_assets (owner_id, kind, mime_type, size_bytes, storage_path)
  values ($1, 'hologram', 'video/mp4', 1, 'x')`, [demo])), "media kinds are a fixed list");
await db.query(`insert into public.ai_actions (owner_id, kind, summary, payload) values ($1, 'create_surprise_page', 'Draft', '{}')`, [demo]);
ok(true, "Muse can propose a surprise page draft");
const pv = await one("select version from public.surprise_pages where id = $1", [pageId]);
await db.query("update public.surprise_pages set title = 'Birthday!' where id = $1", [pageId]);
ok((await one("select version from public.surprise_pages where id = $1", [pageId])).version === pv.version + 1, "surprise pages are versioned");
await db.query("delete from public.voice_greetings where id = $1", [clipId]);
ok((await one("select voice_greeting_id from public.digital_gifts where id = $1", [giftId])).voice_greeting_id === null,
  "deleting a recording leaves the gift (without audio)");
await db.query("delete from public.surprise_pages where id = $1", [pageId]);
ok((await one("select count(*)::int n from public.surprise_contributions where page_id = $1", [pageId])).n === 0,
  "deleting a page deletes its messages and RSVPs");
const pl6 = await one("select limits, features from public.subscription_plans where code = 'plus'");
const fr6 = await one("select limits, features from public.subscription_plans where code = 'free'");
ok(fr6.limits.surprise_pages_per_month === 1 && pl6.limits.surprise_pages_per_month === 10, "surprise pages: Free 1, Plus 10 a month");
ok(fr6.features.virtual_gifts === false && pl6.features.virtual_gifts === true && pl6.features.voice_greetings === true
  && fr6.features.premium_templates === false, "virtual gifts, voice greetings and premium templates are Plus");
ok(fr6.limits.voice_tts_per_month === 0 && pl6.limits.voice_tts_per_month === 30, "text-to-speech: Plus 30 a month");

// ---- Phase 7: Billing -------------------------------------------------------
const demoSub = (await one("select id from public.subscriptions where user_id = $1 limit 1", [demo])).id;
await db.query(`insert into public.billing_checkouts (user_id, provider, provider_ref, plan_code, billing_interval)
  values ($1, 'razorpay', 'sub_abc', 'plus', 'month')`, [demo]);
await db.query(`insert into public.payments (user_id, subscription_id, provider, provider_payment_id, amount_paise, status, receipt_number)
  values ($1, $2, 'razorpay', 'pay_abc', 4900, 'captured', 'LLV-1')`, [demo, demoSub]);
for (const t of ["payments", "billing_checkouts"]) {
  ok(await as(other, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 0, `RLS: other user sees none of demo's ${t}`);
  ok(await as(demo, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 1, `RLS: demo sees own ${t}`);
}
ok(await as(demo, () => throws(() => db.query(`insert into public.payments (user_id, provider, provider_payment_id, amount_paise, status)
  values ($1, 'razorpay', 'forged', 4900, 'captured')`, [demo]))), "RLS: clients cannot record payments");
ok(await as(demo, async () => !(await db.query(`update public.subscriptions set plan_code = 'plus', status = 'active'`)).affectedRows),
  "RLS: clients cannot grant themselves Plus");
ok(await throws(() => db.query(`insert into public.payments (user_id, provider, provider_payment_id, amount_paise, status)
  values ($1, 'razorpay', 'pay_abc', 4900, 'captured')`, [demo])), "a provider payment is recorded once (webhook replays can't duplicate it)");
ok(await throws(() => db.query(`insert into public.payments (user_id, provider, provider_payment_id, amount_paise, status)
  values ($1, 'paypal', 'x', 1, 'captured')`, [demo])), "payment providers are a fixed list");
await db.query(`insert into public.notifications (owner_id, kind, title) values ($1, 'billing', 'Payment failed')`, [demo]);
ok(true, "billing notifications are allowed");
await db.query(`update public.subscriptions set provider = 'dev', simulated = true where id = $1`, [demoSub]);
ok((await one("select simulated from public.subscriptions where id = $1", [demoSub])).simulated === true, "simulated subscriptions are flagged");
await db.query(`delete from public.subscriptions where id = $1`, [demoSub]);
ok((await one("select subscription_id from public.payments where provider_payment_id = 'pay_abc'")).subscription_id === null,
  "billing history outlives the subscription row");

// ---- Phase 8: Advanced experiences -----------------------------------------
const capId = (await one(`insert into public.time_capsules (owner_id, title, unlock_at, status, sealed_at)
  values ($1, 'For 2030', now() + interval '1 year', 'sealed', now()) returning id`, [demo])).id;
await db.query(`insert into public.time_capsule_items (capsule_id, owner_id, kind, body) values ($1, $2, 'note', 'secret words')`, [capId, demo]);
const pg8 = (await one(`insert into public.surprise_pages (owner_id, title, template_key, doc) values ($1, 'T', 't', '{}') returning id`, [demo])).id;
const invId = (await one(`insert into public.collaboration_invites (page_id, owner_id, token_hash, expires_at)
  values ($1, $2, 'hash1', now() + interval '7 days') returning id`, [pg8, demo])).id;
await db.query(`insert into public.surprise_contributions (page_id, owner_id, component_id, kind, name, status, invite_id)
  values ($1, $2, 'tg', 'together', 'Dev', 'pending', $3)`, [pg8, demo, invId]);
const ritId = (await one(`insert into public.relationship_rituals (owner_id, kind, title) values ($1, 'call', 'Sunday call') returning id`, [demo])).id;
await db.query(`insert into public.ritual_logs (ritual_id, owner_id, done_on) values ($1, $2, current_date)`, [ritId, demo]);
await db.query(`insert into public.life_replays (owner_id, year, title) values ($1, 2026, 'My year')`, [demo]);
await db.query(`insert into public.memory_books (owner_id, title) values ($1, 'Our book')`, [demo]);
await db.query(`insert into public.media_render_jobs (owner_id, input) values ($1, '{}')`, [demo]);
for (const t of ["time_capsules", "relationship_rituals", "ritual_logs", "life_replays", "memory_books", "media_render_jobs"]) {
  ok(await as(other, async () => (await one(`select count(*)::int n from public.${t}`)).n) === 0, `RLS: other user sees none of demo's ${t}`);
  ok(await as(demo, async () => (await one(`select count(*)::int n from public.${t}`)).n) >= 1, `RLS: demo sees own ${t}`);
}
ok(await as(demo, async () => (await one("select count(*)::int n from public.time_capsule_items")).n) === 0,
  "RLS: capsule contents are API-only, so a sealed capsule can't be read early through the database API");
ok(await as(demo, async () => (await one("select count(*)::int n from public.collaboration_invites")).n) === 0,
  "RLS: invite token hashes are API-only");
ok(await throws(() => db.query(`insert into public.time_capsules (owner_id, title, unlock_at, status) values ($1, 'x', now(), 'sealed')`, [demo])),
  "a sealed capsule records when it was sealed");
ok(await throws(() => db.query(`insert into public.life_replays (owner_id, year, title) values ($1, 2026, 'Again')`, [demo])),
  "one Life Replay per year");
ok(await throws(() => db.query(`insert into public.relationship_rituals (owner_id, kind, title) values ($1, 'streak', 'x')`, [demo])),
  "ritual kinds are a fixed list");
ok(await throws(() => db.query(`insert into public.surprise_contributions (page_id, owner_id, component_id, kind, name, status)
  values ($1, $2, 'x', 'spam', 'A', 'pending')`, [pg8, demo])), "contribution kinds are a fixed list");
await db.query(`insert into public.media_assets (owner_id, kind, mime_type, size_bytes, storage_path) values ($1, 'video', 'video/mp4', 1, 'v')`, [demo]);
ok(true, "short videos are a media kind");
await db.query("delete from public.time_capsules where id = $1", [capId]);
ok((await one("select count(*)::int n from public.time_capsule_items where capsule_id = $1", [capId])).n === 0,
  "deleting a capsule deletes its contents");
const pl8 = await one("select limits from public.subscription_plans where code = 'plus'");
const fr8 = await one("select limits from public.subscription_plans where code = 'free'");
ok(fr8.limits.time_capsules === 0 && pl8.limits.time_capsules === 50 && fr8.limits.memory_books === 1
  && pl8.limits.video_renders_per_month === 5, "Phase 8 plan limits");

// ---- Phase 9: Operations ---------------------------------------------------
await db.query(`insert into public.staff_roles (user_id, role) values ($1, 'support')`, [other]);
ok(await throws(() => db.query(`insert into public.staff_roles (user_id, role) values ($1, 'superuser')`, [demo])),
  "staff roles are a fixed list");
ok(await as(other, async () => (await one("select count(*)::int n from public.staff_roles")).n) === 0,
  "RLS: staff roles are API-only (no one can read or grant them through the database API)");
ok(await as(demo, () => throws(() => db.query(`insert into public.staff_roles (user_id, role) values ($1, 'admin')`, [demo]))),
  "RLS: a user can't make themselves staff");
await db.query(`insert into public.abuse_reports (target_type, target_id, owner_id, reason) values ('surprise_page', $1, $2, 'spam')`, [pg8, demo]);
ok(await as(demo, async () => (await one("select count(*)::int n from public.abuse_reports")).n) === 0,
  "RLS: owners can't see reports about their pages (or who sent them)");
ok(await throws(() => db.query(`insert into public.abuse_reports (target_type, target_id, reason) values ('diary', $1, 'spam')`, [pg8])),
  "only public links can be reported");
ok(await throws(() => db.query(`insert into public.abuse_reports (target_type, target_id, reason) values ('gift', $1, 'dislike')`, [pg8])),
  "report reasons are a fixed list");
await db.query(`update public.surprise_pages set taken_down_at = now() where id = $1`, [pg8]);
ok(true, "public items can be taken down");
await db.query(`insert into public.worker_heartbeats (worker, version) values ('w1', '0.1.0')`);
ok(await as(demo, async () => (await one("select count(*)::int n from public.worker_heartbeats")).n) === 0, "RLS: worker heartbeats are API-only");
const flags9 = (await db.query("select key, enabled from public.feature_flags where key in ('public_reports', 'maintenance_banner') order by key")).rows;
ok(flags9.length === 2 && flags9[0].enabled === false && flags9[1].enabled === true, "Phase 9 feature flags");

console.log(process.exitCode ? "\nDatabase checks FAILED." : "\nAll database checks passed.");
