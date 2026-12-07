# Deployment

> None of this has been deployed yet. These are the intended targets and the steps the repository
> is prepared for.

## Database: Supabase

1. Create the project (region close to users, e.g. Mumbai `ap-south-1`).
2. `supabase link --project-ref <ref>` then `supabase db push` (applies `supabase/migrations`).
   **Do not** run `supabase/seed/seed.sql` on a hosted project.
3. Auth settings: site URL, redirect allow-list (`https://<web>/auth/callback`), email templates,
   and the Google provider if offered.
4. Run the Supabase security advisor and confirm every table shows RLS enabled.

## API and worker: Google Cloud Run

```powershell
gcloud run deploy lluvia-api --source apps/api --region asia-south1 --allow-unauthenticated
```

(`--allow-unauthenticated` exposes the service publicly. Every `/api/v1` route except `/health`
still requires a valid Supabase JWT, and `/api/docs` is switched off when `APP_ENV=production`.)

- Env: `APP_ENV=production`, `AUTH_DEV_BYPASS=false`, `DEV_AUTO_SEED=false`,
  `DATABASE_URL` (Supabase pooler, `postgresql+asyncpg://…`), `SUPABASE_URL`, `CORS_ORIGINS`.
- `SUPABASE_SERVICE_ROLE_KEY` comes from Secret Manager (`--set-secrets`), never a plain env var in
  source control.
- Worker: deploy the same image as a **Cloud Run job** with command `python -m app.worker --once`,
  triggered every 15 minutes by Cloud Scheduler. It does not need a long-running service.

## Web

Any Node host that runs Next.js 16 (Vercel, or Cloud Run with `next build && next start`).
Public env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_BASE_URL`.

## Mobile: EAS

```powershell
cd apps/mobile; npx eas-cli build --profile preview --platform android
```

- Profiles in `apps/mobile/eas.json`: `development`, `preview` (APK), `production` (AAB / iOS).
- Set `EXPO_PUBLIC_*` values as EAS environment variables.
- Before an App Store release: add Sign in with Apple (required when Google sign-in is offered),
  privacy nutrition labels, and the Play data-safety form, consistent with
  [docs/privacy](../privacy/README.md).
