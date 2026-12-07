# LLUVIA — implementation status

Last updated: 2026-12-07 · Build phase: **2 (My Circle, occasions, calendar)**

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
| Data | ORM matches SQL schema | ✅ | Re-checked column-by-column after the Phase 2 migration: all 18 mapped tables match |
| API | `/health`, `/me` (get/update/delete), `/me/preferences`, `/me/entitlements`, `/dashboard/summary`, `/devices` | ✅ | 28 tests (incl. production hardening: dev bypass refused, docs hidden) |
| API | Plan entitlements and usage meters | ✅ | Free: 25 contacts, 10 AI greetings, 1 surprise page; Plus: 100, 50, 10. Expired or cancelled subscriptions degrade to Free; data is kept |
| API | Account deletion | ✅ | Typed confirmation; uses the Admin API when the service-role key is set (server only); audited |
| Worker | Background worker | ✅ | Expires cancelled subscriptions; purges contacts/occasions 30 days after deletion (tested). `python -m app.worker [--once]` |
| Client | Shared typed API client | ✅ | Used by web and mobile |
| Web | Adaptive desktop dashboard | ✅ | Greeting in the user's timezone, next occasion, journal prompt, stats, 30-day list, plan meters; loading, error and empty states; verified at desktop and 375 px |
| Web | Collapsible sidebar, mobile bottom nav, skip link | ✅ | |
| Web | Onboarding | ✅ | Name, language, timezone |
| Web | Settings: profile, privacy toggles, devices, plan, delete account | ✅ | Journal AI off by default; "hide journal previews" on by default |
| Mobile | Native dashboard (Home) | ✅ | Matches the approved mockup; pull to refresh; typecheck + Android bundle + `expo-doctor` pass |
| Mobile | Tabs: Home, Circle, Create, Journal, Profile | ✅ | Circle is live (Phase 2); Journal shows an honest "in development" screen; Create lists §7.4 items marked SOON |
| Mobile | Profile: plan meters, sign out | 🟡 | Privacy settings, devices and deletion are web-only for now, and the screen says so |
| Mobile | Device registration | ✅ | Once per install; revocable from web settings |
| Mobile | Store binaries | ⬜ | EAS profiles exist; nothing has been built or signed |

## Phase 2 — My Circle, occasions, calendar

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| Data | Migration `20261207000001_circle.sql` | ✅ | Groups versioning, duplicate dismissals, idempotency keys, occasion repeat/Feb-29/notes, `merged_into_id`, profile country. `pnpm db:check`: 30 checks incl. new RLS (group, occasion→contact ownership, dismissals, hidden idempotency keys, private import history) |
| API | Contacts: create, list (search, filters, sort), get, update, delete, bulk actions | ✅ | Search covers names, nickname, organisation, job, email, phone digits. 18 Circle tests + 11 parsing tests (57 API tests in total) |
| API | Plan limit shared by creation, imports and merges | ✅ | Tested on SQLite, including all-or-nothing imports. The concurrent-import guard is a Postgres row lock; correct by design but **not load-tested on Postgres** (SQLite serialises writes anyway) |
| API | Idempotent create / import / merge (`Idempotency-Key`) | ✅ | Tested: a replay returns the first response and creates nothing |
| API | Optimistic concurrency (`version`, 409 with current copy) | ✅ | Contacts, occasions, groups; tested |
| API | Phone/email normalisation (E.164, region from profile country or timezone) | ✅ | Unparseable numbers are kept as typed and flagged |
| API | Duplicate detection, "not the same person", merging | ✅ | Strong = same phone/email; same name = suggestion only. Merge keeps phones, emails, groups, occasions, notes; stricter Muse permissions win (tested) |
| API | CSV and vCard parsing | ✅ | Google/Outlook CSV headers, vCard 2.1/3.0/4.0 folding, quoted-printable, partial birthdays. 2 MB / 2,000-contact caps. Photos and notes ignored |
| API | Import preview and commit, import history | ✅ | Preview marks new / duplicate / possible / repeated; commit adds missing details only, never overwrites |
| API | Occasions CRUD, calendar range, `.ics` export | ✅ | Yearly or one-time; Feb-29 policy; birthdays without a year; export has titles and dates only |
| Web | Circle workspace | ✅ | Create Contact as the primary action; Import and Duplicates secondary. Search, filters, sort, table/card views, multi-select bulk bar, groups panel (create/rename/delete), preview pane (≥1280 px), limit meter. Verified in the browser at desktop and 375 px |
| Web | Create / edit contact, profile page | ✅ | Partial dates, multiple phones/emails, groups, interests, notes, Muse permissions; occasions add/edit/delete; archive, delete with confirmation. Version conflict verified in the browser: edits are kept and only changed fields are re-sent |
| Web | Import: CSV / vCard upload | ✅ | Choose → select (search, select all) → review (per-person action, field choices, limit check) → confirm → summary. Verified in the browser with a vCard |
| Web | Import: browser Contact Picker | 🟡 | Shown only when the browser supports it (feature-detected). Not tested on a real Android Chrome device |
| Web | Duplicates review and merge | ✅ | Verified in the browser (merge and "not the same person") |
| Web | Calendar: month, week, agenda; type and person filters; add occasion; `.ics` download | ✅ | Verified in the browser |
| Web | Sync status and cross-device refresh | 🟡 | Header shows Offline / Saving / Up to date. Supabase Realtime subscription is wired for when Supabase is configured but **has not run against a live project**. Without it, views refresh on focus/reconnect |
| Mobile | Circle tab: search, favourites/archived filters, limit meter, pull to refresh | ✅ | Two primary buttons: Create Contact, Import from Phone Contacts |
| Mobile | Create / edit contact, profile screen | ✅ | Names, relationship, phones, emails, work, birthday/anniversary, notes, favourite; occasions add/delete; archive; delete with confirmation; version-conflict handling like web |
| Mobile | Import from phone contacts (`expo-contacts`) | 🟡 | Explanation → permission → states for granted, limited (iOS 18 "share more"), denied, blocked/restricted/revoked (Open Settings), unsupported. Searchable multi-select (nobody pre-selected) → preview → field choices → confirm → summary. `WRITE_CONTACTS` removed from the build. Typecheck, Android bundle and `expo-doctor` pass; **not yet run on a device or emulator** |
| Mobile | Calendar (month grid + list, type filter) | ✅ | From the Circle header and the Home "Upcoming" tile. Typecheck and bundle only; not run on a device |
| Mobile | Groups, duplicates/merge, interests and Muse permissions editing | ⬜ | Web only for now; the mobile form says so |
| Integrations | Google Contacts import, Google Calendar sync | ⬜ | Need OAuth app review; not built. The import page suggests exporting a vCard from Google instead |
| Sync | Offline write queue | ⬜ | Offline edits fail with a clear message; nothing is half-saved |

## Later phases (not started)

| Phase | Scope |
| --- | --- |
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
  columns match the SQL schema, but no API request has been served from Postgres. Postgres-only
  behaviour (the per-account row lock that serialises concurrent imports, Realtime publication)
  is therefore unverified.
- **Local dev database:** `apps/api/lluvia-dev.db` is never migrated. Delete it after pulling a
  schema change (it holds fictional demo data only).
- **Reminders aren't delivered yet.** Occasions store reminder offsets, but notifications arrive
  with Flow (Phase 4). The UI doesn't promise reminders.
- **No rate limiting** on the API yet. Add it at the edge (Cloud Armor / API gateway) or in the app
  before public launch.
- **No global search or quick-create** in the web header. They were left out rather than shipped
  as non-functional controls.
- **No service worker / offline mode** yet (Phase 3, with the Journal).
- **Mobile** has no password reset, Google or Apple sign-in, onboarding, or privacy settings yet.
  Phone-contact import has not been run on a real device.
- **Logo** is a faithful vector redraw, not the designer's master file.
- **Legal pages** are drafts.
- **Payments** are not integrated; nobody can upgrade to Plus yet, and the UI says so.
