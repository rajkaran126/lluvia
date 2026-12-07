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
ok((await one("select count(*)::int n from public.feature_flags where enabled")).n === 0, "all feature flags off");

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

console.log(process.exitCode ? "\nDatabase checks FAILED." : "\nAll database checks passed.");
