# LLUVIA — implementation status

Last updated: 2026-12-04 · Build phase: **1 (foundation)**

Legend:
- ✅ **Done**: built and verified as described in the notes column.
- 🟡 **Partial**: built, with the gap stated.
- 🔌 **Dev adapter**: works locally with a stand-in, and needs real credentials or a service to go live.
- ⬜ **Not started**: planned for the phase shown.

"Verified" means checked in this repository: automated tests, a production build, a Metro bundle,
or the running app in a browser. Nothing has been run against a real Supabase project, a real
device or an app store yet. See [Known limitations](#known-limitations).

## Phase 1 — foundation

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| Repo | pnpm monorepo: web, mobile, api, shared packages | ✅ | `pnpm install`, one React (19.3) across web and mobile |
| Repo | CI workflow | 🟡 | `.github/workflows/ci.yml` written; every step passes locally, but it has never run on GitHub |
| Repo | Docker Compose dev stack | 🟡 | Written (api, worker, web); not run, because Docker isn't installed on the build machine |
| Design | Design tokens: colours, 5 gradients, type, spacing, radii, shadows, motion | ✅ | `packages/design-tokens`, consumed by the Tailwind preset and the mobile theme |
| Design | Metallic components (buttons, cards, metallic display text) on web and mobile | ✅ | Metallic text is used only at display sizes, with a solid-colour fallback |
| Design | Reduced motion | ✅ | CSS `prefers-reduced-motion`; mobile splash checks the OS Reduce Motion setting |
| Brand | Logo integrated everywhere from one vector | 🟡 | A vector redraw of the approved mark. Replace it with the designer's master vector when available ([brand-assets.md](docs/architecture/brand-assets.md)) |
| Brand | Generated icons: favicon, PWA, apple-touch, Android adaptive, splash, notification | ✅ | `pnpm brand:assets` |
| Web | Landing page | ✅ | Early-access notice; unbuilt features labelled "Rolling out"; no testimonials or invented stats |
| Web | Pricing, Privacy, Terms pages | ✅ | Legal pages are marked as drafts, not yet reviewed by counsel |
| Mobile | Animated brand splash | ✅ | Minimum 900 ms; skipped when Reduce Motion is on |
| Auth (web) | Email + password sign up / sign in | 🔌 | Supabase Auth; demo mode when Supabase isn't configured |
| Auth (web) | Email confirmation, password reset, update password | 🔌 | Pages and callback built; needs a Supabase project to send email |
| Auth (web) | Google sign-in | 🔌 | Uses Supabase OAuth; the provider must be enabled in Supabase |
| Auth (web) | Protected routes (proxy) | ✅ | `/app` and `/onboarding` redirect to login; verified in the browser |
| Auth (mobile) | Email + password sign in / sign up, secure token storage | 🔌 | Chunked SecureStore adapter; demo mode without Supabase |
| Auth (mobile) | Password reset, Google, Apple | ⬜ | Use the web for password reset for now. Apple sign-in is required before an iOS store release if Google is offered |
| Auth (API) | JWT verification (HS256 secret or JWKS) | ✅ | Tested with HS256; JWKS path not exercised against a real project |
| Auth (API) | Dev-only `dev-<uuid>` tokens | ✅ | Refused at startup unless `APP_ENV` is development or test |
| Data | Supabase schema: 22 tables, enums, triggers | ✅ | `pnpm db:check` applies it to embedded Postgres |
| Data | Row-Level Security on every table | ✅ | `pnpm db:check` verifies cross-user isolation, blocked client inserts and blocked plan self-upgrade |
| Data | Signup trigger: profile, preferences, workspace, Free plan | ✅ | Verified by `pnpm db:check` |
| Data | ORM matches SQL schema | ✅ | Checked column-by-column against the migrated schema |
| API | `/health`, `/me` (get/update/delete), `/me/preferences`, `/me/entitlements`, `/dashboard/summary`, `/devices` | ✅ | 28 tests (incl. production hardening: dev bypass refused, docs hidden) |
| API | Plan entitlements and usage meters | ✅ | Free: 25 contacts, 10 AI greetings, 1 surprise page; Plus: 100, 50, 10. Expired or cancelled subscriptions degrade to Free; data is kept |
| API | Account deletion | ✅ | Typed confirmation; uses the Admin API when the service-role key is set (server only); audited |
| Worker | Background worker | ✅ | One job: expire cancelled subscriptions after their period ends. `python -m app.worker [--once]` |
| Client | Shared typed API client | ✅ | Used by web and mobile |
| Web | Adaptive desktop dashboard | ✅ | Greeting in the user's timezone, next occasion, journal prompt, stats, 30-day list, plan meters; loading, error and empty states; verified at desktop and 375 px |
| Web | Collapsible sidebar, mobile bottom nav, skip link | ✅ | |
| Web | Onboarding | ✅ | Name, language, timezone |
| Web | Settings: profile, privacy toggles, devices, plan, delete account | ✅ | Journal AI off by default; "hide journal previews" on by default |
| Mobile | Native dashboard (Home) | ✅ | Matches the approved mockup; pull to refresh; typecheck + Android bundle + `expo-doctor` pass |
| Mobile | Tabs: Home, Circle, Create, Journal, Profile | ✅ | Circle and Journal show honest "in development" screens; Create lists §7.4 items marked SOON |
| Mobile | Profile: plan meters, sign out | 🟡 | Privacy settings, devices and deletion are web-only for now, and the screen says so |
| Mobile | Device registration | ✅ | Once per install; revocable from web settings |
| Mobile | Store binaries | ⬜ | EAS profiles exist; nothing has been built or signed |

## Later phases (not started)

| Phase | Scope |
| --- | --- |
| 2 | My Circle (contacts, imports with duplicate preview), occasions, calendar |
| 3 | My Journal (offline editor, media, mood), Private Vault (client-side encryption), data export, PWA/offline |
| 4 | Wishes (AI greetings), reminders and scheduled delivery, Flow |
| 5 | Muse, Memories |
| 6 | Moments (surprise pages), gifts, invitations, voice greetings |
| Billing | Razorpay / Play / App Store subscriptions (Plus ₹49/month, ₹499/year) |

## Known limitations

- **No real Supabase project has been used.** Auth emails, OAuth and JWKS verification are wired to
  Supabase's documented APIs but were not exercised end to end. The SQL was verified on embedded
  Postgres (PGlite) with stand-ins for `auth.users` and `auth.uid()`.
- **The API has only been run on SQLite.** The Postgres path (asyncpg) shares the ORM, and the ORM
  columns match the SQL schema, but no API request has been served from Postgres.
- **No rate limiting** on the API yet. Add it at the edge (Cloud Armor / API gateway) or in the app
  before public launch.
- **No global search or quick-create** in the web header. They were left out rather than shipped
  as non-functional controls.
- **No service worker / offline mode** yet (Phase 3, with the Journal).
- **Mobile** has no password reset, Google or Apple sign-in, onboarding, or privacy settings yet.
- **Logo** is a faithful vector redraw, not the designer's master file.
- **Legal pages** are drafts.
- **Payments** are not integrated; nobody can upgrade to Plus yet, and the UI says so.
