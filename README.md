# LLUVIA — Let love rain.

A private personal-life, relationship and celebration ecosystem: journal, people you love, the
occasions that matter, and beautiful ways to celebrate them. Not a social network.

> **Status: Phases 1–9 of the build plan.** Accounts, the dashboard, settings, the shared design
> system, **My Circle** (contacts, groups, imports with duplicate preview, merging), occasions, the
> calendar, **My Journal** (offline-first diary with photos, voice notes, moods, letters, the
> client-side encrypted Private Vault and export), **Wishes** (AI greetings, card studio), **Flow**
> (reminders and scheduled sends, notifications) and **LLUVIA intelligence** (Memories, Muse, Journal
> AI, search by meaning, writing style) and **celebrations** (surprise websites, voice greetings, virtual
> gifts, gift ideas and history) and **billing** (Razorpay on the web, Google Play and App Store in the
> apps, one account-wide Plus) and **advanced experiences** (time capsules, Together, rituals, Life Replay,
> relationship recaps, memory books, slideshow videos) are built on web and mobile. **No real AI, embedding or
> messaging, text-to-speech or payment provider has been called yet**: development uses clearly labelled
> stand-ins, including a simulated checkout where no money moves. Phase 9 added production hardening (security
> headers, rate limits, abuse reports, a privacy-preserving admin area, monitoring) and deployment scripts for
> Google Cloud Run, Vercel and EAS, but **nothing has been deployed yet** and the mobile app has not yet been run on a device. See
> [STATUS.md](STATUS.md) for the exact, item-by-item state.

## Repository layout

```
apps/
  api/        FastAPI service (Python 3.12+) + background worker (app/worker.py)
  web/        Next.js 16 web app: landing, auth, desktop dashboard, settings
  mobile/     Expo (React Native) app for Android and iOS
packages/
  design-tokens/  colours, gradients, type, spacing, Tailwind preset, the logo vector
  contracts/      TypeScript types shared by web, mobile and the API client
  validation/     zod schemas (sign-up, profile, onboarding)
  api-client/     typed fetch client for the LLUVIA API
  config/         shared constants (API base URL, demo identifiers)
supabase/
  migrations/     the database schema: single source of truth (tables, RLS, triggers)
  seed/           fictional demo data for local Supabase only
assets/brand/     generated logo files (SVG/PNG) and share image
scripts/          brand asset generator, database checks
docs/             architecture, security, privacy, deployment
```

## Quick start (no accounts needed)

Without Supabase credentials, everything runs locally in **demo mode**: the API uses SQLite and
creates a fictional demo account ("Ananya", 4 demo contacts). Nothing is sent anywhere: without AI
keys, "Write with AI" produces labelled sample text; emails are written to `apps/api/.outbox/`;
WhatsApp sends are simulated. Each is marked as simulated in the app.

Prerequisites: Node 22+, pnpm 9, Python 3.12+.

```powershell
pnpm install
```

```powershell
cd apps/api; python -m venv .venv; .venv\Scripts\pip install -r requirements-dev.txt; copy .env.example .env; cd ../..
```

Then, in two terminals:

```powershell
pnpm dev:api
```

```powershell
pnpm dev:web
```

For reminders and scheduled sends (Flow), run the worker in a third terminal:

```powershell
pnpm dev:worker
```

Open http://localhost:3000, choose **Sign in → Enter demo workspace**. API docs: http://localhost:8000/api/docs.

> **Upgrading an earlier checkout:** the local SQLite file is created once and never migrated.
> Delete `apps/api/lluvia-dev.db` before starting the API so it is recreated with the current
> tables (it only ever holds fictional demo data). Journal files are stored under
> `apps/api/.media` in development.
>
> **Offline web app:** the service worker registers only in a production build (`pnpm build:web`
> then `pnpm --filter @lluvia/web start`), or in dev with `NEXT_PUBLIC_ENABLE_SW=1`.

### Mobile

```powershell
copy apps\mobile\.env.example apps\mobile\.env
```

```powershell
pnpm dev:mobile
```

Uses a development build or Expo Go on the same network. The Android emulator reaches the API at
`10.0.2.2:8000`; a physical phone needs your computer's LAN IP in `EXPO_PUBLIC_API_BASE_URL`
(native apps are not subject to CORS). Store builds use EAS (`apps/mobile/eas.json`); no signed
binaries are produced by this repo.

## Running against Supabase

1. Create a Supabase project (or `supabase start` with the Supabase CLI).
2. Apply `supabase/migrations/*` (`supabase db push`, or the CLI applies them on `start`).
   `supabase/seed/seed.sql` is for **local** projects only.
3. Set the values from [.env.example](.env.example) in each app's env file:
   - API: `DATABASE_URL` (Postgres), `SUPABASE_URL` or `SUPABASE_JWT_SECRET`, `APP_ENV=production`,
     `AUTH_DEV_BYPASS=false`, `DEV_AUTO_SEED=false`, optional `SUPABASE_SERVICE_ROLE_KEY` (server only).
   - API media: the journal migration creates the private `journal-media` bucket. With
     `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and a Postgres `DATABASE_URL`, photos and voice notes
     are stored there; outside development, uploads are refused until this is set. (The Supabase storage
     adapter hasn't been run against a real project yet.)
   - Web/mobile: the project URL and **anon** key only.
4. For Google sign-in on the web, enable the Google provider in Supabase Auth and add
   `<site>/auth/callback` to the redirect allow-list.

Once Supabase is configured, demo mode switches off automatically on web and mobile.

## Checks

| Command | What it does |
| --- | --- |
| `pnpm test:api` | API tests (pytest, SQLite) |
| `pnpm db:check` | Applies migrations + seed to an embedded Postgres and checks triggers and RLS isolation |
| `pnpm --filter @lluvia/vault-crypto test` | Private Vault encryption tests (round trips, wrong passphrase/recovery code, tampering) |
| `pnpm typecheck` | TypeScript for web and mobile |
| `pnpm build:web` | Production build of the web app |
| `pnpm test:e2e` | Browser smoke tests with an accessibility scan (Playwright + axe; uses installed Edge locally, reuses running dev servers) |
| `pnpm --filter @lluvia/mobile doctor` | Expo dependency/config checks |
| `pnpm brand:assets` | Regenerates every logo/icon file from the single vector in `packages/design-tokens` |

CI runs all of these on every pull request, and also builds and starts the API container and lints the deploy
scripts ([.github/workflows/ci.yml](.github/workflows/ci.yml)). Deploys are a separate, manual workflow
([.github/workflows/deploy.yml](.github/workflows/deploy.yml)).

## Documentation

- [STATUS.md](STATUS.md): feature checklist and known limitations
- [docs/architecture](docs/architecture/README.md): how the pieces fit, key decisions
- [docs/architecture/brand-assets.md](docs/architecture/brand-assets.md): logo and icon pipeline
- [docs/security](docs/security/README.md): auth, RLS, secrets, dev-only paths
- [docs/privacy](docs/privacy/README.md): what is stored, how it is protected, AI rules
- [docs/security/vault-review.md](docs/security/vault-review.md): internal review of the Private Vault
- [docs/deployment](docs/deployment/README.md): environments, Cloud Run, Supabase, Vercel, EAS, rollback, backups
- [docs/operations/runbook.md](docs/operations/runbook.md): alerts, staff rules, common tasks, data retention
