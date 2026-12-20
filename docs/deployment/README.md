# Deployment

> **Status: prepared, not yet run.** Nothing has been deployed. The scripts and workflow below are written
> and linted (shellcheck, YAML) and the container image is built and started in CI, but they have not yet been
> run against a real Google Cloud project, Supabase project, Vercel project or the app stores. Expect to fix
> small things on the first staging deploy.

## Environments

| | Development | Staging | Production |
|---|---|---|---|
| Database / auth | SQLite + demo account | Supabase project (own) | Supabase project (own) |
| API | `uvicorn` on your machine | Cloud Run `lluvia-api-staging` | Cloud Run `lluvia-api-production` |
| Worker | `python -m app.worker` | Cloud Run jobs + Cloud Scheduler | Cloud Run jobs + Cloud Scheduler |
| Web | `next dev` | Vercel preview/staging domain | Vercel production domain |
| Mobile | Expo Go / dev client | EAS `preview` (APK, internal) | EAS `production` (AAB, iOS) |
| Secrets | `apps/api/.env` (never committed) | Secret Manager `staging-*` | Secret Manager `production-*` |
| Payments | Simulated checkout | Razorpay **test** keys, Play/App Store sandbox | Live keys |

Staging and production are separate Google Cloud projects (recommended) or at least separate service accounts,
secrets and Supabase projects. Never point staging at production data.

The API refuses to start in `staging`/`production` with SQLite, without Supabase sign-in verification, without
`MEDIA_SIGNING_SECRET`/`LINK_SIGNING_SECRET` (32+ characters), or with non-https CORS origins. The development
switches (`AUTH_DEV_BYPASS`, `DEV_AUTO_SEED`, simulated checkout) are refused outside development.

## First-time setup (once per environment)

Prerequisites: `gcloud`, the Supabase CLI, a GitHub repository with Actions, a Vercel account, an Expo account.

1. **Supabase.** Create the project (region `ap-south-1`, Mumbai). Auth → URL configuration: site URL and the
   redirect allow-list (`https://<web>/auth/callback`). Enable the providers you offer. Do **not** run
   `supabase/seed/seed.sql` on a hosted project. Run the Supabase security advisor after the first migration and
   confirm every table has RLS enabled. Turn on Point-in-Time Recovery for production (paid add-on).
2. **Google Cloud.**
   ```powershell
   $env:LLUVIA_PROJECT="your-project"; $env:LLUVIA_ENV="staging"; $env:LLUVIA_GITHUB_REPO="owner/lluvia"
   bash infrastructure/gcp/bootstrap.sh
   ```
   This enables the APIs, creates the Artifact Registry repository, least-privilege service accounts (API,
   worker, scheduler, deployer), **empty** secrets, and keyless GitHub deploys (Workload Identity Federation —
   no key files). It prints what to configure next.
3. **Secret values.** Add only what you use; anything left empty shows as "Not configured" in the app and the
   admin area. Generate signing secrets with `openssl rand -base64 48`.
   ```bash
   printf '%s' "$VALUE" | gcloud secrets versions add staging-media-signing-secret --data-file=-
   ```
   Required: `DATABASE_URL` (Supabase pooler, `postgresql+asyncpg://…`), `SUPABASE_URL` (or
   `SUPABASE_JWT_SECRET`), `SUPABASE_SERVICE_ROLE_KEY`, `MEDIA_SIGNING_SECRET`, `LINK_SIGNING_SECRET`.
   Optional: AI (`GEMINI_API_KEY`, `GROQ_API_KEY`), `GOOGLE_TTS_API_KEY`, Razorpay, Resend, WhatsApp, Expo push,
   `METRICS_TOKEN`, and the files `google-play-service-account` (JSON) and `apple-root-ca-g3` (Apple's root
   certificate, downloaded from apple.com/certificateauthority).
4. **GitHub.** Settings → Environments → create `staging` and `production` (add required reviewers to
   production). Variables: `GCP_PROJECT`, `GCP_REGION`, `GCP_WIF_PROVIDER`, `GCP_DEPLOYER_SA`, `PUBLIC_WEB_URL`,
   `PUBLIC_API_URL`, `CORS_ORIGINS`, and optionally `PUSH_ENABLED`, `GOOGLE_PLAY_PACKAGE_NAME`,
   `APPLE_BUNDLE_ID`, `EMAIL_FROM`. Secret: `SUPABASE_DB_URL` (direct connection string, for migrations).
5. **Budget and monitoring.**
   ```bash
   LLUVIA_BILLING_ACCOUNT=… LLUVIA_BUDGET_INR=5000 bash infrastructure/gcp/budget.sh
   LLUVIA_ALERT_EMAIL=… PUBLIC_API_URL=https://api.… bash infrastructure/gcp/monitoring.sh
   ```
   Budgets alert at 50 %, 90 %, 100 % and forecast 100 %; they don't cap spending. Also set hard quotas in each
   provider's console (Gemini/Groq, Google TTS, Resend, Meta WhatsApp); LLUVIA's own per-plan meters cap use per
   account.
6. **Staff access.** After the first deploy, sign in once, then grant your account a role from a machine that
   can reach the database (roles can't be granted through the API):
   ```bash
   cd apps/api && DATABASE_URL=… python -m app.staff grant <your-account-id> admin --by "your name"
   ```

## Deploying

GitHub → Actions → **Deploy** → choose the environment. The workflow:

1. applies new migrations (`supabase db push`),
2. builds the image (`apps/api/Dockerfile`, includes FFmpeg) and deploys the API **with no traffic**,
   smoke-tests the new revision's `/api/v1/health`, and only then moves traffic to it,
3. deploys the worker as four Cloud Run jobs and (re)creates their Cloud Scheduler triggers:

   | Job | Schedule (UTC) | Work |
   |---|---|---|
   | `frequent` | every 2 min | Flow deliveries, capsule/letter unlock notices, slideshow renders |
   | `quarter-hourly` | every 15 min | occasion reminders, search indexing, billing lifecycle, Muse expiry |
   | `hourly` | :07 | rate-limit pruning |
   | `daily` | 03:23 | retention purges (deleted records, orphaned images, old notifications, reports, audit log) |

   Deliveries are deduplicated in the database, so a retried or overlapping run can't send twice. Cloud Tasks is
   not used: the database-backed queue already provides retries with backoff.

**Web (Vercel).** Import the repository, root directory `apps/web`, framework Next.js. Environment variables per
environment: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_BASE_URL`. Pushes to
`main` deploy production; pull requests get preview deployments (point previews at staging). The
Content-Security-Policy is built from these variables at build time.

**Mobile (EAS).**
```powershell
cd apps/mobile; npx eas-cli build --profile preview --platform android      # APK for testers
npx eas-cli build --profile production --platform all                       # AAB + iOS
npx eas-cli submit --profile production --platform android                  # Play internal track, draft
```
Set `EXPO_PUBLIC_*` values as EAS environment variables. Signing keys are managed by EAS (or upload your own).
Before the first store release:
- Sign in with Apple (required on iOS when Google sign-in is offered).
- App Store privacy "nutrition labels" and the Play data-safety form, consistent with [docs/privacy](../privacy/README.md).
- In-app purchase products `lluvia_plus_monthly` / `lluvia_plus_yearly` in both stores; Play real-time developer
  notifications to `https://<api>/api/v1/webhooks/google-play?token=<GOOGLE_PLAY_RTDN_TOKEN>`; App Store Server
  Notifications v2 to `https://<api>/api/v1/webhooks/app-store`.
- Demo credentials for reviewers on a staging-like account (never a real person's account).

## Rolling back

- **API:** `bash infrastructure/gcp/rollback.sh` lists revisions; `rollback.sh <revision>` moves all traffic
  back instantly.
- **Worker:** re-run the Deploy workflow on the earlier commit (or `deploy-worker.sh <older-sha>`).
- **Web:** Vercel → Deployments → promote the previous deployment.
- **Database:** migrations are forward-only. Every migration so far only adds tables, columns or constraints, so
  older API revisions keep working against a newer schema; roll the code back, not the schema. If a migration
  itself is wrong, write a new corrective migration. For data loss, restore with PITR (below).
- **Mobile:** stores can't roll back; ship a new build. Keep the API backwards-compatible with the previous app
  version.

## Backups and recovery

| What | How | Retention |
|---|---|---|
| Database | Supabase daily backups (Pro plan); Point-in-Time Recovery add-on for production | 7 days daily (Pro); PITR window as purchased |
| Media (Supabase Storage) | Not covered by database backups. Schedule a copy of the buckets to a Cloud Storage bucket with object versioning if you need restore of deleted media | As configured |
| Secrets | Secret Manager keeps every version | Until destroyed |
| Container images | Artifact Registry, tagged by commit | Add a cleanup policy (e.g. keep 30) |

Restore drill (do this on staging before launch, then twice a year): restore a backup into a new Supabase
project, point a staging API revision at it, and check sign-in, a diary entry, and a Vault unlock.

What can't be recovered: Private Vault content whose passphrase and recovery code are both lost (by design), and
anything deleted more than the backup window ago.

## Health and monitoring

- `/healthz` — process is up (no database). `/api/v1/health` — database reachable.
- `/api/v1/internal/ready` — database and worker heartbeat (503 if the worker hasn't reported for 20 minutes
  in staging/production).
- `/api/v1/internal/metrics` — Prometheus text, aggregate counts only; enabled by `METRICS_TOKEN`.
- Logs are JSON (one line per request: route template, status, duration, request id, hashed caller — never
  query strings, headers or bodies). Every response has an `X-Request-ID` a person can quote to support.
- The admin area (`/admin`, staff only) shows accounts, subscriptions, usage, storage, jobs, failed deliveries,
  provider configuration, reports, feature flags, templates and the audit log.
