# LLUVIA — implementation status

Last updated: 2026-12-20 · Build phase: **9 (Production readiness — prepared; not yet deployed)**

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
| Mobile | Tabs: Home, Circle, Create, Journal, Profile | ✅ | Circle, Journal, Wishes and Flow are live. Create opens diary entries, AI greetings, cards and reminders; later-phase items stay marked SOON |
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
| Sync | Offline write queue for Circle | ⬜ | Offline Circle edits fail with a clear message; nothing is half-saved. (The Journal has its own offline queue, Phase 3) |

## Phase 3 — My Journal, moods, Private Vault

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| Data | Migration `20261208000001_journal.sql` | ✅ | `journals`, `journal_categories`, `journal_entries`, `journal_attachments`, `mood_records`, `vault_keys`, with RLS, versioning and the `touch_row` trigger. `pnpm db:check` passes (incl. cross-user isolation on every journal table, AI access off by default, custom moods need a label) |
| API | Entries: create (client UUID, idempotent), list (search, type/tag/mood/favourite/media/Vault filters, date range), get, update (`version`, 409 with the current copy), delete | ✅ | 21 journal tests (78 API tests in total). Bodies are a whitelisted structured document, never HTML; unknown nodes are rejected |
| API | Delete | ✅ | Words and files are wiped immediately; an empty tombstone tells other devices, and the worker purges it after 30 days (tested) |
| API | Journals (notebooks), categories, tags, calendar, On This Day | ✅ | On This Day honours the per-entry exclusion and the global setting (tested) |
| API | Letters | ✅ | Private and unsent letters are never sent anywhere. A letter to your future self is withheld by the API until its opening time (tested). This is a server rule, **not** a cryptographic time-lock, and the UI says so |
| API | Photos and voice notes | ✅ | Photos are re-encoded on the server, which strips EXIF/GPS (tested). Voice notes are checked by type and magic bytes but **not re-encoded**. Limits: photos 25 MB, audio 50 MB / 30 minutes; plan storage quota (Free 500 MB, Plus 5 GB). Signed URLs expire after 30 minutes. Adding or removing a file doesn't change the entry's version |
| API | Moods | ✅ | Self-reported mood, optional intensity 1–5, custom label, note; overview counts only. No scores, interpretations or clinical claims |
| API | Diary export and account data export | ✅ | Zip: Markdown + JSON, with or without media. Vault entries and files stay encrypted, together with the wrapped key. Every plan (tested) |
| Storage | Local file store (dev) | ✅ | Used in every test and in the browser checks |
| Storage | Supabase Storage adapter | 🔌 | Private bucket via the Storage REST API with the service-role key (server only). Written to the documented API; **never run against a real project** |
| Vault | Client-side encryption (`packages/vault-crypto`) | ✅ | XChaCha20-Poly1305 (`@noble/ciphers`) with entry/file IDs bound as associated data. Passphrase → scrypt (N=2^15, r=8, p=3); 160-bit recovery code → HKDF-SHA256; both wrap one random Vault key. No custom primitives. 9 unit tests. **No independent audit** of how LLUVIA uses these libraries |
| Vault | What the server sees | ✅ | Ciphertext only for title, words, tags, letter recipient, transcripts and files (checked in the database and the stored media files). Visible metadata: date, type, favourite/pin flags, sealing time, file sizes and counts. Vault content is never sent to AI |
| Web | Journal workspace (§6.4) | ✅ | Entry list with search and filters, rich editor (headings, lists, checklists, quotes, bold/italic/underline, dividers, inline photos and voice notes), mood, letters, tags, categories, notebooks, privacy options, full-screen writing. Verified in the browser at desktop and 375 px |
| Web | Autosave and offline writing | ✅ | Every change is saved to IndexedDB first and synced by a queue under a cross-tab Web Lock. Verified with the API stopped: edits kept, header shows Offline, synced when the API came back |
| Web | Conflicts and deletions on other devices | ✅ | Never overwrites: the other device's version stays and this device's edits become a "conflicted copy" (Vault copies are re-encrypted). Logic exercised in the browser; two-device conflicts were reproduced only with two tabs |
| Web | Calendar and moods pages | ✅ | Mood calendar by week, month and year; counts and average intensity; delete a mood. Verified in the browser |
| Web | Private Vault: set up, unlock, lock, auto-lock, recovery, change passphrase, erase | ✅ | Verified in the browser: wrong passphrase refused, recovery code accepted in any case/spacing, old passphrase rejected after reset. Auto-lock time is a setting (default 5 minutes) |
| Web | Export buttons | ✅ | Settings → diary (with or without media) and all data |
| Web | Service worker (offline app shell) | 🟡 | Caches the journal pages and static assets; never caches API traffic; caches cleared on sign-out. Production build passes, but **booting the production build fully offline has not been verified** |
| Web | Privacy copy | ✅ | Standard entries are described as not end-to-end encrypted; the Vault's visible metadata is listed; no audit is claimed; privacy and export are on every plan |
| Mobile | Journal tab | ✅ | Today's prompt, quick starts (gratitude, future letter, unsent letter, Vault), On This Day, search, filters (favourites, letters, photos, voice, Vault), entries not yet synced, pull to refresh |
| Mobile | Entry editor | 🟡 | Block editor (paragraphs, headings, quotes, bulleted/numbered lists, checklists, dividers), photos from the library or camera, voice notes (up to 30 minutes), moods, letters with sealing (presets or a date), tags, favourite/pin, On This Day exclusion, delete. **Limits:** editing a block that has bold/italic/underline from the web keeps its words but drops that formatting (the editor warns first); nested lists are read-only; no voice-note transcripts on the phone |
| Mobile | Offline queue | ✅ | Unsynced entries, moods and the file list are kept in one file encrypted with XChaCha20-Poly1305 under a random key in the Keychain / Keystore. Queued Vault files are stored only as ciphertext; queued standard files sit unencrypted in the app's private folder until they upload. Same conflict rules as the web |
| Mobile | Moods and calendar screens | ✅ | Record a mood; week/month mood calendar with counts; journal month calendar with the day's entries and "Write for this day" |
| Mobile | Journal lock (biometrics) | ✅ | Face ID / Touch ID / fingerprint with passcode fallback; re-locks after a minute in the background. An access lock, not encryption, and the screen says so |
| Mobile | Private Vault | 🟡 | Unlock with the passphrase, or with biometrics after opting in (the key is kept in secure hardware behind biometric authentication; biometrics aren't part of the encryption). Locks when the app leaves the foreground and after the auto-lock time; open Vault entries are saved first. Read, write, photos and voice notes work. **Set-up, recovery and passphrase changes are web-only**, and the app says so. scrypt runs in JavaScript (Hermes), so unlocking with the passphrase may take several seconds; a progress figure is shown |
| Mobile | Checks | 🟡 | Typecheck, Android and iOS Metro bundles and `expo-doctor` (20/20) pass. **Nothing has been run on a device or emulator** |
| Phase 4 | Notifications and writing reminders | ✅ | Built in Phase 4 (see below) |
| Not built | Video and document attachments; moving an existing entry into the Vault; Journal AI (Muse) | ⬜ | Muse permission per entry is stored (off by default) but nothing reads entries |
| Not built | Biometric lock on the web | ⬜ | Browsers have no equivalent; the Vault's passphrase is the web protection |

## Phase 4 — Wishes, card studio, Flow

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| Data | Migration `20261209000001_wishes_flow.sql` | ✅ | `greetings`, `greeting_versions`, `templates`, `cards`, `media_assets`, `scheduled_jobs`, `deliveries`, `delivery_attempts`, `notifications`, `recipient_consents`, `channel_opt_outs`, `webhook_events`, with RLS. `pnpm db:check` passes (incl. cross-user isolation, notification kinds limited to the defined ones, cards versioned) |
| API | Tests | ✅ | 117 API tests in total: 13 Wishes, 26 Flow |
| Wishes | AI greetings: occasion, 11 languages (English, Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, Spanish), 8 tones, length, emoji, emotion/humour/formality/personal sliders, notes, 3 variations | 🔌 | Gemini first, Groq as fallback (tested with mocked providers). **Neither has been called with a real key.** Without keys, development uses a labelled sample-text generator: English only, can't translate or change tone, and every screen says "Development sample text", never "AI". Outside development, AI is reported as unavailable |
| Wishes | Privacy of AI prompts | ✅ | Only the contact details the person allowed for AI are sent (tested); the diary is never used. Notes are passed as information, not instructions |
| Wishes | Allowance | ✅ | Free 10, Plus 50 per month; generation is idempotent (retries aren't charged twice) and a failed generation is refunded (tested). Sample text counts too, so the meter behaves the same as with a provider |
| Wishes | Editing, versions, restore, conflicts, favourites, search, templates (17 greeting, 8 card), save as template | ✅ | Autosave with version checks; a conflict loads the latest text and keeps yours in History. Verified in the browser |
| Wishes | Translate, change tone, fix grammar | 🔌 | Provider-backed. In development, grammar is a light local tidy and translate/tone are disabled with a reason |
| Wishes | Share it yourself: copy, WhatsApp link (`wa.me`), email (`mailto:`), system share sheet | ✅ | Opens the person's own app with the text filled in; LLUVIA sends nothing |
| Cards | Web card studio (Fabric.js 7) | ✅ | Text, photos, shapes, 12 stickers, metallic gradients, layers (hide/lock/order), align, undo/redo (100 steps), keyboard moves, autosave, PNG/JPEG download, save as template. Verified in the browser |
| Cards | Mobile touch editor | 🟡 | Same document format. Tap to select, drag to move, buttons to move/resize/rotate/reorder (an alternative to dragging), text editing, colours, stickers, shapes, photos (uploaded, metadata stripped on the server), background, layers, undo/redo, autosave, share as PNG/JPEG. **Limits:** metallic gradients on text render as a solid colour on the phone (the editor says so); exports are at screen resolution; no pinch gestures. Typecheck and bundles only; **not run on a device** |
| Cards | Attaching cards to scheduled sends | ⬜ | Scheduled sends carry the greeting text only, and the UI says so |
| Flow | Scheduling engine | ✅ | Timezone-aware (DST gaps and overlaps, 31st-of-month, Feb 29 policies), once/daily/weekly (chosen days)/monthly/yearly, end dates. Missed runs within a grace window still run (reminders 12 h, sends 6 h); older ones are marked **Missed**, never sent late. Tested |
| Flow | Occasion reminders | ✅ | Derived from occasions and reminder offsets; follow edits, deletions and timezone changes (tested). Arrive at the reminder time in Settings. Link opens a greeting composer for that occasion |
| Flow | Diary reminders (§13.6) and custom reminders | ✅ | Diary reminder notifications never contain diary text, and respect the "journal reminders" switch (tested). Repeating reminders are Plus |
| Flow | Honest statuses | ✅ | Scheduled → Queued → Sending → Accepted by provider → Delivered / Failed / Cancelled / Missed. "Accepted by provider" is not shown as delivered. Simulated deliveries carry a flag and are labelled "simulated" everywhere (tested) |
| Flow | Retries | ✅ | Transient failures retry after 1 min, 5 min, 25 min and 2 h (5 attempts), then the person is notified and the send refunded (tested) |
| Flow | Automated email (Resend) | 🔌 | Plus only, 60 sends a month, optional approval before each send (on by default for repeating sends), plan re-checked at send time, one-click unsubscribe link, webhook marks delivered / bounces (Svix signature verified, tested). In development, emails are written to `apps/api/.outbox/` and marked simulated. **Never sent through Resend for real** |
| Flow | Automated WhatsApp (Meta WhatsApp Business Platform) | 🔌 | From LLUVIA's business sender only, with an approved template, behind the `automated_whatsapp` flag, and **only after the recipient agrees by sending `JOIN <code>` from their own number** (tested with mocked webhooks). The owner shares the consent link themselves. In development a labelled page simulates the agreement. **No Meta account, template or number has been set up** |
| Flow | Push notifications (Expo) | 🔌 | Off unless `PUSH_ENABLED`. The phone registers only when the person taps "Turn on push" in Flow, and only in a build with an EAS project id. Previews are hidden by default ("You have a new reminder."); diary content is never included. Taps open the matching screen. **Never sent to a real device** |
| Flow | Worker and production scheduling | 🟡 | `pnpm dev:worker` (or `python -m app.worker`) dispatches every 30 s and reconciles occasion reminders every 10 min. `POST /api/v1/internal/flow/tick` (bearer secret) lets an external scheduler drive it. **Cloud Scheduler / Cloud Tasks are not configured** |
| Flow | Notification centre | ✅ | Web bell with unread badge and the Notifications page; mobile bell and screen. Read notifications kept 180 days, unread 365 (worker prunes). Verified in the browser |
| Flow | Data export | ✅ | The account data export now includes `wishes.json` (greetings with history, templates, cards, schedules, deliveries, notifications, WhatsApp agreements without their link tokens) and card photos (tested) |
| Web | Wishes library, composer, greeting editor, card studio, Flow, notifications, consent and unsubscribe pages | ✅ | Verified in the browser in demo mode (Free plan). **The Plus email/WhatsApp scheduling path is covered by API tests but wasn't clicked through in the browser** |
| Web | Web push (VAPID) | ⬜ | Not built; the web uses the in-app notification centre |
| Mobile | Wishes list, composer, greeting editor (AI tools, versions, sharing), card editor, Flow, new reminder / schedule, notifications | 🟡 | Typecheck, Android and iOS Metro bundles and `expo-doctor` (20/20) pass. **Nothing has been run on a device or emulator** |

## Phase 5 — LLUVIA intelligence

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| Data | Migration `20261210000001_intelligence.sql` | ✅ | `memories`, `memory_sources`, `memory_embeddings`, `journal_entry_embeddings`, `writing_profiles`, `ai_conversations`, `ai_messages`, `ai_actions`, `journal_reflections`, `user_preferences.memory_ai_enabled`, plan limits. `pnpm db:check` passes (incl. cross-user isolation, embeddings unreadable by clients, ≤ 5 style examples, cascade deletes) |
| API | Tests | ✅ | 149 API tests in total, 32 of them for intelligence |
| Memories | Persistent relationship memory: add, edit, pin, categories, per-person, per-memory "AI may use this", account-wide switch, bulk revoke, duplicate check | ✅ | Free 100, Plus 2,000. Verified in the browser |
| Memories | Journal-to-Memories | ✅ | The person picks an excerpt from an entry (checked against the entry's text); optional AI tidy-up (Plus + Journal AI). Source and consent recorded. Deleting the entry asks whether to keep or delete memories kept from it |
| Search | Search by meaning (memories, diary) | 🔌 | Gemini embeddings (`gemini-embedding-001`) — **never called with a real key**. Development uses a word-hashing stand-in that the UI labels "matches shared words, not meaning". Vectors are stored as arrays and compared in the API; **pgvector is not used**. Free plan and no-provider fall back to keyword search |
| Engine | Relationship Intelligence Engine | 🔌 | Greeting context in permission layers (per-person switch → allowed fields; memory switch → allowed memories, most relevant first), avoids repeating recent greetings, reports `context_used` on screen. Occasion suggestions ("greeting written" on the overview) and conversation starters (Plus) are provider-backed; starters use the development assistant without a key |
| Style | Writing-style adaptation | 🔌 | Up to 5 examples (Plus) passed as style samples. Effect on output is untested without a real model — the development generator ignores style |
| Journal AI | Summaries, reflections, gratitude, achievements, themes for an entry or a period; save, list and delete reflections | 🔌 | Plus + Settings switch + per-entry permission; Vault entries and sealed letters excluded; one-off Vault text only after a confirmation, never stored. Recorded points (with entry links) are shown apart from the generated reflection. **Without a provider, a rule-based "Development assistant (not AI)" answers** — it quotes and counts, it doesn't understand |
| Muse | Chat with tools, proposals that need approval, 7-day expiry, conversation history | 🔌 | Plus, `ai_assist` allowance (Plus 300/month, refunded on failure). Read tools run directly; changes (reminders, cancelling a scheduled item, saving a memory, a diary entry) wait for approval and are re-validated. Never sends messages. **Without a provider, Muse is a rule-based stand-in that recognises a few phrasings and says so on screen.** Tool use with a real model is untested |
| Privacy | Permissions, revocation, export | ✅ | Revoking AI access deletes search indexes; the account export adds `intelligence.json` (no vectors). Tested |
| Web | Memories, Muse, Reflect (period reflections, saved reflections, diary search), entry AI panel, "keep as a memory", contact memories and starters, Settings → AI & memories, composer "what was used" | 🟡 | Typecheck and production build pass. Checked in the browser in demo mode: Memories, Reflect and Muse plan gates, the Journal → Reflect links, and (with the demo temporarily on Plus) a Muse turn that proposed a reminder awaiting approval, labelled as the development stand-in. **Approving from the browser, the entry AI panel and settings were not clicked through this time**; they are covered by API tests |
| Mobile | Memories (list, search, add/edit, keep from an entry), Muse chat with approvals, contact memories, profile switch, composer "what was used" | 🟡 | Typecheck and Android/iOS Metro bundles pass; **not run on a device**. `expo-doctor` now flags 8 Expo packages as behind newer SDK 58 patch/minor releases (not upgraded; still the same 8 packages after adding expo-iap in Phase 7). Journal AI tasks, Reflect and writing style are web-only for now (the app says where to find them) |

## Phase 6 — Celebration experiences

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| Data | Migration `20261217000001_celebrations.sql` | ✅ | Surprise pages, visitor messages/RSVPs, anonymous counts, rate-limit counters, voice greetings, digital gifts, gift ideas; Muse can propose a page. `pnpm db:check` passes (136 checks, incl. cross-user isolation, API-only counters, https-only links, virtual-only gift kinds) |
| API | Tests | ✅ | 169 API tests in total; 20 for Phase 6 (incl. a CORS regression found in the browser check) |
| Moments | Surprise website builder: 17 section types (welcome, greeting, cake with candles, gift unwrapping, memory timeline, gallery/scrapbook/slideshow, countdown, letter, voice/music, celebration effects, quiz, treasure hunt, hidden messages, message wall, invitation, RSVP, finale), 14 templates (10 categories; 4 Plus) | ✅ | Structured documents, no HTML. Draft and published versions are separate; hidden sections never publish; half-finished pages can't be published. Free 1 / Plus 10 new pages a month, counted on first publish only |
| Moments | Sharing and privacy | ✅ | 128-bit links that can be replaced, unpublishing, optional password (scrypt, rate limited), scheduled opening, expiry, private 30-minute draft preview links, link previews that reveal nothing by default, `noindex`. Visitor messages held for approval; RSVPs private; anonymous counts opt-in and skipped under GPC/DNT |
| Moments | Memory timelines and greetings | ✅ | The owner can copy chosen memories or a Wishes greeting into a page; nothing is linked or exposed otherwise |
| Moments | Microphone candle blowing | 🟡 | Optional, local loudness only, never recorded; a button always works. Not tried on real microphones |
| Voice | Text-to-speech (Google Cloud TTS: 11 languages, female/male, speed) | 🔌 | Plus, 30 a month, refunded on failure (tested with a mocked provider). **Never called with a real key**; without one it is reported unavailable — there is no simulated speech |
| Voice | Recording, upload, playback, download, sharing | ✅ | Web MediaRecorder and mobile expo-audio; type/size/signature checks; music needs a rights confirmation. No voice cloning |
| Gifts | Virtual flowers, gift boxes, greeting gifts with animated reveal links | ✅ | Plus. Optional photo, voice note and reveal time; "opened" flag disclosed and skipped under GPC/DNT; reminder to share via Flow. **No payments, merchants or physical orders** |
| Gifts | Ideas (budget/occasion/interest), wishlist, history | ✅ | Fixed catalogue, every plan, no AI. Shared virtual gifts are added to history |
| Gifts | Personalised recommendations | 🔌 | Plus, AI assistance allowance; same permission layers as greetings; skips gifts already given. Development uses the catalogue, labelled "not AI" |
| Muse | Gift ideas and surprise-page drafts | 🔌 | `suggest_gifts` (read) and `create_surprise_page` (proposal; created only on approval, never published) |
| Web | Moments list, template picker, editor with live preview and autosave, public `/s/[slug]`, preview, gift reveal `/g/[slug]`, Gifts, Voice greetings, contact card | ✅ | Typecheck and production build pass. Checked in the browser in demo mode: public page (cake, gift, wall message → approve → shown), password page (wrong/right password), create from template, autosave, publish, share; on Plus: virtual gift create → share → reveal; voice page with text-to-speech unavailable. Recording in the browser wasn't exercised (no microphone in the test browser) |
| Mobile | Moments (list, templates, form-based editor, settings, publish/share, responses), Gifts, Voice greetings (record, play, share file), Create tab, Home, contact links | 🟡 | Typecheck and Metro bundles; **not run on a device**. The mobile editor has no live preview (it opens a private preview link in the browser) and gift reveal times are set on the web |
| Data | Export and deletion | ✅ | Export adds `celebrations.json` and celebration media (no password hashes or link slugs); account deletion removes the files; unused photos are purged after a day |

## Phase 7 — Monetisation

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| Data | Migration `20261217000002_billing.sql` | ✅ | `payments`, `billing_checkouts`, grace/simulated columns on `subscriptions`, a `billing` notification kind. `pnpm db:check` passes (148), incl. clients can't record payments or grant themselves Plus, payments recorded once, history outlives the subscription row |
| API | Tests | ✅ | 183 API tests in total; 14 for billing |
| Entitlements | Centralised Free/Plus entitlements with per-account grants | ✅ | One resolver (`effective_plan`) for every limit and feature, contact imports included; time-limited grants override plan limits/features. Monthly meters reset on the 1st |
| Usage | Usage tracking and dashboard | ✅ | AI greetings, AI assistance, surprise pages, automated sends, text-to-speech (monthly); people, memories, celebration media, card images, diary storage (totals). Over-limit items are listed and stay readable, editable, exportable and deletable |
| Web | Razorpay subscriptions (₹49/month, ₹499/year) | 🔌 | Checkout via Razorpay Checkout; Plus granted only after the signature is checked *and* Razorpay reports the subscription active; signed, de-duplicated webhooks for charges, failures, cancellation and completion; cancel at period end; refresh status. **Never run against Razorpay** (tested with mocked API calls). Without keys, development shows a clearly simulated checkout (no money moves) with renew/fail/end controls |
| Android | Google Play Billing | 🔌 | `expo-iap` 6.7.3 in the app (subscribe, restore, manage in Play); server verification with the Play Developer API (service account), account binding, acknowledgement, RTDN webhook. **No Play Console product or service account has been set up; never run on a device** (needs a store/dev build, not Expo Go — the app says so) |
| iOS | App Store (StoreKit 2) | 🔌 | `expo-iap` in the app; server verifies signed transactions and Server Notifications V2 up to Apple Root CA - G3 (tested with a generated certificate chain), account binding via `appAccountToken`, refunds end Plus. **No App Store Connect product set up; never run on a device** |
| Lifecycle | Renewal, failed payments, grace, cancellation, restoration, cross-platform sync | ✅ | Failed renewal → 7-day grace (configurable) with an in-app notification → Free. Cancelled → Plus until the period ends. Store purchases restored with "Restore purchases". One live Plus per account across stores (a second is refused). Downgrade keeps all data |
| History | Billing history, receipts | ✅ | Every charge, failure and refund; printable receipts with receipt numbers (payment receipts, **not GST tax invoices**). Included in the account export |
| Templates | Premium templates | ✅ | 4 Plus greeting templates and 4 Plus card templates (plus 4 Plus surprise-page templates from Phase 6); locked for Free (content withheld, API refuses) |
| Web | Plan & billing page, receipt page, upgrade links | ✅ | Checked in the browser in demo mode: simulated upgrade → Plus with updated allowances → failed renewal → grace notice → receipt → end → "Plus has ended" notification |
| Mobile | Plan & billing screen (store purchase, restore, manage, usage, history) | 🟡 | Typecheck and Metro bundles. **Not run on a device**; store purchasing needs a development/store build |
| Gift orders | Real-money gifting (`gift_orders`) | ⬜ | Deliberately not built: stays disabled until commercial agreements and provider integrations exist (spec §27) |

## Phase 8 — Advanced experiences

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| Data | Migration `20261220000001_advanced.sql` | ✅ | Time capsules and items, Together invites, rituals and logs, Life Replays, memory books, media render jobs; video media kind; letter unlock-notice column. `pnpm db:check` passes (170), incl. capsule contents and invite hashes unreadable by clients |
| API | Tests | ✅ | 194 API tests in total; 11 for Phase 8 |
| Capsules | Time capsules (private or shared link): letters, photos, recordings, short videos, memories; seal; opening reminders | ✅ | Plus, 50 capsules. Sealed contents withheld by the API from everyone until the opening time — a server rule, **not** cryptographic time-locking, and the UI says so. Opening notices never include contents |
| Letters | Letters to your future self: "ready to open" notice | ✅ | Built on Phase 3's sealed letters (still a server rule, not a time-lock). Notice sent once, no contents |
| On This Day | Resurfacing with per-entry and per-date exclusions | ✅ | From Phase 3 (unchanged) |
| Together | Invite people to add messages and photos to a surprise page | ✅ | Plus. Hashed, expiring, revocable invite links; works on drafts; rate limited; photos re-encoded; owner approves each contribution; new "From all of us" section. Group creation beyond contributions (co-editing) isn't built |
| Rituals | Recurring relationship rituals | ✅ | Plus (repeating reminders). Weekly days / monthly / yearly via Flow; pause, resume, mark done with a note; no streaks |
| Replay | Life Replay (yearly) | 🔌 | Plus. Suggestions from favourites/photos/travel/gratitude/tags; the person chooses; Vault and sealed letters excluded. Recap, timeline and photo-scrapbook views; print/PDF; turn into a memory book. Optional story follows Journal AI rules — **written by the development stand-in here, never by a real model** |
| Recaps | Yearly relationship recaps | 🔌 | Every plan: memories, greetings, surprise pages, gifts and rituals with one person (never the diary). Optional story (Plus) uses only memories AI may use — development stand-in only so far |
| Books | Personal memory books | ✅ | Chapters by month or from a Life Replay, editable titles, reorder/remove, covers, colours, photo layouts, print/save as PDF via the browser (**no server-side PDF engine**). Free 1 book/20 entries; Plus 20/500 + extra covers and layouts |
| Video | Slideshow videos (FFmpeg) | 🔌 | Plus, 5 a month, refunded on failure; rendered by the worker. **FFmpeg isn't installed on this machine, so the feature reports itself unavailable here; rendering was tested with a simulated FFmpeg run only** |
| Video | Short video uploads in capsules | ✅ | MP4/MOV/WebM, ≤ 2 min, ≤ 50 MB, signature-checked; not transcoded. Diary entries still don't take video |
| Web | Capsules (+ shared page), Together (editor invites + contributor page), rituals, recap, Life Replay, memory books (+ print), slideshows | 🟡 | Typecheck and production build pass. Checked in the browser in demo mode (on a simulated Plus subscription): create a capsule, add a letter, seal it (contents then hidden); Life Replay choose → save → recap view → "Make a memory book" → book renders; add a weekly ritual. **Not clicked through:** Together contributor page, shared capsule link, recap page, slideshows (FFmpeg absent), book editing and printing — these are covered by API tests only |
| Mobile | Capsules (create, add letter/photo/video/recording/memory, seal, open), rituals, recap, memory books (read) | 🟡 | Typecheck and Metro bundles; **not run on a device**. Life Replay, book editing/PDF, Together invites and slideshows are web-only; videos in opened capsules play on the web |

## Phase 9 — Production readiness

| Area | Item | Status | Notes |
| --- | --- | --- | --- |
| API | Startup guard for staging/production | ✅ | Refuses SQLite, missing sign-in verification, short signing secrets, http CORS origins (tested) |
| API | Security headers, request IDs, JSON access logs | ✅ | No query strings, headers or bodies logged; callers hashed (tested) |
| API | Rate limiting | ✅ | Per-minute sliding window per caller, `429` + `Retry-After`; per instance (use Cloud Armor for a global limit). Client address read from the trusted `X-Forwarded-For` hop only (tested) |
| API | Abuse reports and takedowns | ✅ | "Report this" on surprise pages, gifts, shared capsules and Together invitations; staff take down / restore; owner notified without reporter details; honeypot and rate limit (tested; report → take-down → link gone checked in the browser) |
| API | Admin API (aggregates and metadata only) | ✅ | Overview, accounts, subscriptions, jobs and failed deliveries, providers, reports, feature flags, templates, audit log; a test checks no diary/memory text appears in any admin response; account views and every change audited |
| API | Staff roles | ✅ | `support` / `admin`, granted only with `python -m app.staff` (audited); admin API is 404 to non-staff |
| API | Monitoring endpoints | ✅ | `/internal/ready` (database + worker heartbeat), `/internal/metrics` (Prometheus text, token-protected, aggregates only) |
| Worker | Heartbeats, job groups, retention | ✅ | `--job a,b,c` for scheduled groups; resolved reports kept 1 year, audit log 2 years |
| Web | Admin area `/admin` | ✅ | 10 pages, staff-gated, noindex, no-store; all checked in the browser with an admin role |
| Web | Security headers and Content-Security-Policy | ✅ | Checked in development and on a local production build (no violations, no `unsafe-eval`, HSTS). Inline scripts still allowed (Next.js) |
| Web | Accessibility scan | 🟡 | axe (WCAG 2.2 AA rules) on landing, sign-in, overview and a public page: no serious or critical issues after fixing low-contrast muted text in 7 places. Other pages not yet scanned automatically |
| Tests | Browser end-to-end | 🟡 | Playwright: 5 smoke tests (headers, accessibility, demo sign-in, reporting, admin gate) pass locally on Edge. Not yet the full functional list in the spec; no Jest/Maestro native tests yet |
| Tests | API | ✅ | 205 API tests (11 new for Phase 9); 180 database checks; 10 Vault crypto tests (1 new) |
| Vault | Internal security review | 🟡 | [docs/security/vault-review.md](docs/security/vault-review.md): one fix (bounded key-derivation settings, tested). **Not an independent audit**; biometric unlock untested on devices |
| Deploy | Dockerfile (API + worker, with FFmpeg) | 🟡 | Written; CI builds and starts it. Not built locally (Docker isn't installed here) |
| Deploy | Google Cloud scripts: bootstrap, deploy API (smoke test before traffic), worker jobs + Cloud Scheduler, rollback, budget, monitoring | 🟡 | `infrastructure/gcp`, shellcheck-clean. **Never run against a real project** |
| Deploy | GitHub Actions deploy workflow | 🟡 | Manual, per environment, keyless (Workload Identity Federation), migrations first. Never run |
| Deploy | Vercel (web), EAS (mobile), store submission notes | 🟡 | Documented in [docs/deployment](docs/deployment/README.md); EAS submit defaults to Play internal track as a draft. Nothing submitted |
| Docs | Deployment, rollback, backups, operations runbook, retention | ✅ | [docs/deployment](docs/deployment/README.md), [docs/operations/runbook.md](docs/operations/runbook.md) |
| Devices | Real-device and cross-browser testing | ⬜ | Not done: needs physical Android/iOS devices, Safari and Firefox. Only Edge/Chromium tested |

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
- **No real messaging, AI, embedding or text-to-speech provider has been used.** Gemini (text and embeddings), Groq, Google Cloud TTS, Resend, Meta WhatsApp and Expo push
  are written to their documented APIs and tested with mocks; development uses clearly labelled
  stand-ins (sample text, a rule-based assistant, word-matching search, a local email outbox, simulated
  WhatsApp). Nothing claims a real send or real AI. Muse and Journal AI prompts have not been tested
  against a real model, including for prompt injection.
- **Nothing is deployed.** The Cloud Run, Cloud Scheduler, Secret Manager, monitoring and budget scripts and the
  deploy workflow are written and linted but have never run against a real Google Cloud project; expect fixes on
  the first staging deploy. Reminders need the worker: locally `pnpm dev:worker`; in production the scheduled
  Cloud Run jobs. Cloud Tasks isn't used (the database queue retries with backoff).
- **Rate limiting is per API instance** (in memory), so the effective limit grows with the number of Cloud Run
  instances. Put Cloud Armor in front for a hard global limit. Supabase Auth's own sign-in rate limits and
  CAPTCHA must be configured on the hosted project.
- **Not tested on real devices or browsers other than Edge/Chromium.** Safari, Firefox, Android, iOS and tablets
  are untested; the automated accessibility scan covers four pages.
- **No global search or quick-create** in the web header. They were left out rather than shipped
  as non-functional controls.
- **Mobile** has no password reset, Google or Apple sign-in, onboarding, or privacy settings yet.
  Phone-contact import has not been run on a real device.
- **Journal on the web keeps unsynced drafts in IndexedDB unencrypted** (protected by the browser profile).
  Vault drafts are stored encrypted. Clearing site data removes anything not yet synced.
- **Sealed letters** are kept closed by the API, not by encryption: a database administrator could read a
  standard sealed letter, and the full account export includes it. The UI says so before sealing.
- **The Private Vault has had no independent security review.** It uses audited open-source primitives
  (`@noble/ciphers`, `@noble/hashes`) in a standard construction. An internal review
  ([vault-review.md](docs/security/vault-review.md)) found and fixed one issue; an external audit is still needed.
- **Mobile journal not run on a device**: photo picking, recording, biometrics and SecureStore are wired to
  Expo SDK 58's documented APIs and type-check and bundle, but haven't run on hardware.
- **Logo** is a faithful vector redraw, not the designer's master file.
- **Legal pages** are drafts, and LLUVIA makes no claim of legal compliance (e.g. India's DPDP Act) until counsel
  has reviewed the product, the privacy policy and the processor agreements.
- **No real payment has been taken.** Razorpay, Google Play and App Store billing are written to their documented
  APIs and tested with mocks and generated certificates. Before launch: create the plans/products, run
  sandbox purchases end to end, confirm GST invoicing requirements (receipts here are not tax invoices), and
  review store policies for the regions you sell in.
