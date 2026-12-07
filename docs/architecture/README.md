# Architecture

```
 ┌──────────────┐   ┌──────────────┐
 │  Web (Next)  │   │ Mobile (Expo)│        both use @lluvia/api-client + Supabase Auth (anon key)
 └──────┬───────┘   └──────┬───────┘
        │ Bearer <Supabase JWT>                       ┌──────────────────────────┐
        ▼                                             │ Supabase                 │
 ┌──────────────────────────┐     asyncpg             │  Auth (users, OAuth)     │
 │ FastAPI  /api/v1         │ ───────────────────────▶│  Postgres + RLS          │
 │  verifies JWT (HS256/JWKS)│                        │  (schema = migrations/)  │
 └──────────────────────────┘                         └──────────────────────────┘
 ┌──────────────────────────┐            ▲
 │ Worker  (python -m app.worker)        │  same image, models and settings as the API
 └──────────────────────────┘ ───────────┘
```

## Responsibilities

- **Supabase Auth** owns identities and sessions. Web keeps the session in cookies (`@supabase/ssr`).
  Mobile keeps it in the OS keychain/keystore (SecureStore, chunked to stay under per-item limits).
- **The API** is the only writer for anything with business rules: plan limits, entitlements,
  billing state, audit logs, account deletion. Clients may read some of their own rows directly
  through RLS. They cannot insert contacts (limits are enforced in the API) or change subscriptions.
- **The worker** runs periodic jobs. In Phase 1 that is one job: expiring cancelled subscriptions.
  Reminders, AI queues and scheduled delivery join it in later phases.
- **Shared packages** keep web and mobile consistent: one set of design tokens, one logo vector,
  one set of API types, one API client, one set of validation schemas.

## Key decisions

| Decision | Why |
| --- | --- |
| **SQL migrations in `supabase/migrations` are the single schema source of truth.** No Alembic. | RLS policies, triggers on `auth.users` and enum types are Postgres/Supabase features. Two tools owning one schema drift apart. The ORM maps existing tables (`create_type=False`), and `pnpm db:check` plus a column-by-column comparison keep them aligned. |
| **The API reads the user's timezone for "today".** | Occasions are calendar dates. A birthday is "today" in the user's timezone, not the server's. Feb 29 occasions follow a per-occasion policy (Feb 28 or Mar 1). |
| **Expired or cancelled plans degrade to Free at read time.** | Entitlements never depend on a job having run. Downgrades pause premium features and never delete data. |
| **Demo mode only when Supabase isn't configured.** | Lets the product run fully offline for development and review. Demo data is fictional and labelled "(Demo)" in the UI. Dev tokens are refused at startup outside development and test. |
| **One React version (19.3) across the monorepo.** | pnpm is in `hoisted` mode for React Native/Metro. Two Reacts in one hoisted tree broke the web build, so web runs Next 16 on React 19. |
| **The worker lives in the API package.** | It needs the same settings, models and services. A separate package would duplicate them. |
| **Unbuilt modules are shown as "in development", never as working UI.** | Spec rule: no fake or misleading placeholders. |

## Request flow (example: dashboard)

1. The client gets an access token from Supabase (or the demo token in demo mode).
2. `GET /api/v1/dashboard/summary` with `Authorization: Bearer …`.
3. The API verifies the JWT. It creates the profile/workspace/subscription if missing (idempotent;
   the signup trigger normally does this), computes "today" in the profile's timezone, and returns
   the next occasion, 30-day list, stats, journal prompt and `is_demo_data`.

## Errors

Every API error has the shape `{"error": {"code", "message", "details"}}`. The client maps network
failures to `network_unavailable`, so the UI can show "We can't reach LLUVIA" without guessing.
