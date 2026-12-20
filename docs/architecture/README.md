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
- **The worker** runs periodic jobs: expiring cancelled subscriptions, and permanently purging
  contacts, occasions and diary tombstones 30 days after they were deleted. Reminders, AI queues and scheduled
  delivery join it in later phases.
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

## My Circle (Phase 2)

**Writes go through the API.** Creating contacts, imports and merges all touch the plan limit, so
the API is the only writer. RLS still isolates every Circle table per person, so a client that
reads directly (for example Supabase Realtime) only ever sees its own rows.

| Concern | How it works |
| --- | --- |
| Plan limit (Free 25, Plus 100) | Shared by manual creation, imports and merges. Every limit-sensitive write first takes a row lock on the person's profile (`SELECT … FOR UPDATE`), then counts and writes in one transaction. Two concurrent imports therefore can't both squeeze past the limit. An import is all-or-nothing: if it doesn't fit, nothing is written (`409 contact_limit_reached` with `used`, `limit` and `requested`). Archived contacts count; deleted ones don't. |
| Retries | `POST /contacts`, `/contacts/merge` and `/contacts/imports/commit` accept an `Idempotency-Key`. The first response is stored (`idempotency_keys`, not readable by clients) and replayed, so a retry after a dropped connection can't create duplicates. |
| Concurrent edits | Contacts, occasions and groups carry a `version`, bumped on every write by the API and by a database trigger. A `PATCH` must send the version it was based on, or it gets `409 version_conflict` with the current copy. The check and the write happen under a row lock. Web and mobile pin the version when an edit form opens and send only the fields the person changed. On a conflict they keep the edits on screen, load the newer copy and ask the person to save again. A change to an untouched field is never overwritten. |
| Cross-device sync | When Supabase is configured, the web app subscribes to Realtime changes on `contacts`, `occasions`, `contact_groups` and `contact_group_members` (the migration adds them to the `supabase_realtime` publication) and refreshes affected views. Both apps also refetch on focus and reconnect, and the web header shows Offline / Saving / Up to date. There is no offline write queue yet: offline edits fail with a clear message and nothing is lost on the server. |
| Phone numbers | Stored as E.164 using `phonenumbers`. The default region is the profile's country, else one derived from its timezone. Numbers that can't be parsed are kept as typed and flagged in the import preview. |
| Duplicates | Strong match: the same normalised phone or email. Possible match: the same normalised name; this is a suggestion only and never merged automatically. "Not the same person" is remembered per pair. |
| Merging | The person picks the main profile and, for fields that differ, which value to keep. Phones, emails, groups and occasions are combined. Notes are appended. Muse permissions take the stricter of the two (allowed only if all allowed; the intersection of allowed fields). Merged-away records are soft-deleted with `merged_into_id`. |
| Importing into an existing contact | Adds missing details only; never overwrites anything the person saved. |
| Import history | Each import keeps a batch row and, per person, only their name and which fields were imported — not their numbers or emails. |
| Partial dates | Birthdays without a year are stored with year 1904 (a leap year, so 29 February is valid) and `year_known = false`. |
| Calendar export | `GET /calendar/export.ics` returns titles and dates only (yearly `RRULE`s, with Feb-29 rules matching each occasion's policy). |

## My Journal (Phase 3)

| Concern | How it works |
| --- | --- |
| Document format | Entry bodies are a small structured document (paragraphs, headings 1–3, bullet/numbered/task lists, quotes, rules, hard breaks, bold/italic/underline, attachment references). The API whitelists node types and attributes (`services/journal_doc.py`) and rejects anything else, so HTML never enters the database. The web editor is TipTap with the same node set; the phone uses a block editor (`apps/mobile/lib/blocks.ts`) that writes untouched blocks back byte-for-byte. |
| Offline-first writing | Every change is saved on the device first, then synced by a queue: IndexedDB on the web (`apps/web/lib/journalSync.ts`, one sync at a time across tabs via the Web Locks API), and an XChaCha20-Poly1305-encrypted outbox file on the phone (`apps/mobile/lib/journalSync.ts`, key in SecureStore). Entry IDs are UUIDs generated on the device, so a retried create is idempotent. A record is removed from the queue only if it wasn't edited again while its request was in flight. |
| Conflicts | Each edit is based on the version the editor loaded. A `409 version_conflict` (or a 404/`entry_deleted` for an entry deleted elsewhere) never overwrites: the server copy stays and the local edits are saved as a new "conflicted copy" entry (re-encrypted under its new ID for Vault entries). If the 409's current copy already equals what was sent (a retry of a request that did succeed), it counts as synced. |
| Files | `POST /journal/entries/{id}/attachments` (multipart). Photos are re-encoded server-side (EXIF/GPS stripped, thumbnail made); voice notes are type- and magic-byte-checked. Files are served by signed URLs that expire after 30 minutes: HMAC-signed `/api/v1/media/...` URLs from the local store in development, Supabase Storage signed URLs in production. Uploads don't change the entry's version, so adding a photo can't make an open editor conflict. |
| Deletion | Deleting an entry wipes its words and files immediately and leaves an empty tombstone so other devices learn about it; the worker removes tombstones after 30 days. |
| Letters | Future letters are sealed by `unlock_at`: until then the API returns the entry with `sealed: true` and no content. This is access control, not cryptography. |
| Private Vault | `packages/vault-crypto`, shared by web and mobile. A random 256-bit Vault key encrypts each entry's payload (title, body, tags, letter recipient, transcripts) and each file with XChaCha20-Poly1305; the entry or file ID is the associated data, so ciphertext can't be swapped between records. The key is wrapped twice: under a scrypt-derived key from the passphrase, and under an HKDF-derived key from a 160-bit recovery code. The server stores only the wrapped keys, KDF parameters and ciphertext (`vault_keys`, `journal_entries.vault_*`). Changing the passphrase or recovery code re-wraps the same key; no entries are re-encrypted. |
| Vault on devices | The unwrapped key lives in memory only and is wiped on lock (manual, auto-lock timer, app backgrounded on the phone, sign-out). On the phone, biometric unlock stores a copy of the key in SecureStore with `requireAuthentication`; it is bound to the Vault's `key_id` and deleted if the Vault is reset elsewhere. |
| Moods | `mood_records`: self-reported mood, optional 1–5 intensity, custom label and note, optionally linked to an entry. The overview endpoint returns counts and averages only. |
| Export | `GET /journal/export` (diary) and `GET /me/export` (everything) stream a zip: Markdown + JSON per entry, optional media, and Vault entries/files still encrypted with the wrapped key material. |
| Web offline shell | `public/sw.js` caches built static assets and journal page navigations (network first) and never caches API responses. It registers only in production builds or with `NEXT_PUBLIC_ENABLE_SW=1`; sign-out deletes its caches. |

## Wishes and Flow (Phase 4)

| Concern | How it works |
| --- | --- |
| AI greetings | `services/ai.py` tries Gemini, then Groq. Prompts carry only the occasion, settings, the recipient's name, the contact details the person allowed for AI, and the person's notes (as data, never as instructions). The diary is never read. `services/dev_generator.py` is a development stand-in whose output is labelled sample text (`provider: "dev"`, `ai_status.simulated`). Generation takes an `Idempotency-Key`; usage is charged once and refunded on failure. |
| Greetings | `greetings` with optimistic `version`; every change appends a `greeting_versions` row (generated, translated, tone, grammar, manual, restored), so History can compare and restore. |
| Card document | One JSON format (`CardDoc`, version 1) shared by the web Fabric.js studio and the phone's touch editor, validated server-side (`services/card_doc.py`: element types, paint values, sizes, unique IDs, image assets owned by the caller). Stickers and heart/star shapes are SVG paths in a 100×100 box (`STICKER_PATHS`), so both editors draw the same art. Photos are re-encoded on upload and served by signed URLs. |
| Scheduling | `scheduled_jobs` holds the rule (local time, timezone, recurrence, weekdays, Feb-29 policy, end date) and `next_run_at`. `services/flow.py` computes occurrences with `zoneinfo` (DST gaps run at the first valid instant; overlaps run once). The worker (`python -m app.worker`) claims due jobs every 30 s, creates one `deliveries` row per occurrence (unique per job and time, so a retry can't double-send), and reconciles occasion reminders every 10 minutes. `POST /internal/flow/tick` lets an external scheduler drive the same code. |
| Channels | `services/channels.py`: in-app notifications, Expo push, Resend email, Meta WhatsApp (business sender, approved template, recipient consent, feature flag). Development adapters (`dev-outbox`, `dev-whatsapp`) mark every result `simulated`. A delivery is `submitted` when the provider accepts it and `delivered` only when a signed webhook says so. Transient failures retry 4 times with backoff. |
| Notifications | `notifications` rows are the record; push is best effort. Links are web paths; the phone maps them to screens (`routeForLink`). |

## LLUVIA intelligence (Phase 5)

| Concern | How it works |
| --- | --- |
| Memories | `memories` (category, optional contact, `ai_allowed`, pinned, `version`) with `memory_sources` linking a memory to the diary entry it came from (`consent_at` records that the person chose to keep it; `source_deleted_at` is set if the entry is later deleted and the memory kept). Duplicates are caught by normalised text or embedding similarity ≥ 0.93 and returned as `409 possible_duplicate` so the person decides. |
| Embeddings | `services/embeddings.py`: Gemini `gemini-embedding-001` (768 dimensions, normalised) when `GEMINI_API_KEY` is set; in development without a key a labelled word-hashing stand-in (`simulated: true`, it does not understand meaning). Vectors live in `memory_embeddings` and `journal_entry_embeddings` as `real[]` (JSON on SQLite) with a content hash, and cosine similarity is computed in the API over one person's rows. **pgvector is not used**; that keeps the schema portable and is fine at personal scale, and is the upgrade path if it isn't. Embedding tables have no client RLS policy, so only the API can read them. The worker (`index_for_search`, every 5 min) fills gaps; saving never waits on indexing. |
| AI context | `services/intelligence.contact_context` builds what a greeting may use, in layers: the request switch → the contact's `ai_context_allowed` → `ai_allowed_fields` for profile fields, and the account's `memory_ai_enabled` → each memory's `ai_allowed` for memories (most relevant first, by similarity to the occasion). Recent greetings to the same person are passed so the AI avoids repeating them. Every response returns `context_used`, and the UI shows it. The diary is never part of greeting context. |
| Writing style | `writing_profiles`: up to 5 examples the person writes or picks (Plus), passed as `<style_examples>` data. Off unless the profile is on and the request asks for it. |
| Journal AI | `services/journal_ai.py`, Plus + the account switch + each entry's "AI may read this entry". Vault entries and sealed letters are never selected. Decrypted Vault text can be sent from the device for one request after an explicit confirmation; it is used for that request only and never stored or indexed. Output separates **recorded** points (each cited to entries the AI was allowed to read; other IDs are dropped) from the **generated** reflection. Reflections are saved only when the person asks. |
| Muse | `services/muse.py`: a JSON tool protocol (`{"reply", "tool_calls"}`, validated with pydantic), at most 4 steps and 3 calls per step. Read tools (occasions, contacts, memories, scheduled items, diary search within Journal AI rules) run immediately. Anything that changes data (reminders, cancelling a scheduled item, saving a memory, creating a diary entry) becomes an `ai_actions` proposal that runs only when the person approves it, re-validated at that moment, and expires after 7 days. Muse never sends messages. Each turn charges the `ai_assist` allowance once and refunds it if the turn fails. |
| Dev stand-ins | `services/dev_intelligence.py` answers journal, memory-proposal, starter and Muse tasks with fixed rules when no AI provider is configured, labelled "Development assistant (not AI)". |

## Moments, voice greetings and gifts (Phase 6)

| Concern | How it works |
| --- | --- |
| Surprise pages | `surprise_pages` hold a draft `doc` and a separate `published_doc`, both validated by `services/moments_doc.py`: a list of 17 known section types with bounded plain-text fields (no HTML, markdown or scripts), photo and audio references that must belong to the owner, and unique section IDs. Hidden sections are stripped when publishing; `publish_problems` blocks publishing a half-finished page. Templates (`services/moment_templates.py`) are starting documents; 4 are Plus. The month's allowance (`surprise_pages` meter) is charged once per page, on first publish. |
| Public pages | Served only by the API under `/public/s/{slug}` (web route `/s/[slug]`). Order of checks: unknown/unpublished → 404; expired → 410; before `unlock_at` → "locked" (no content); password set → "password" until a signed 24-hour access token (bound to the password version) is presented. Responses carry only the published document, signed URLs for exactly the media it references, and approved wall messages; `X-Robots-Tag: noindex` and `no-store`. A private 30-minute signed preview link shows the draft. |
| Visitor input | Message-wall posts and RSVPs (`surprise_contributions`) are rate limited per salted hash of the client address (`rate_limit_buckets`, pruned hourly), capped per page, filtered by a honeypot, and wall posts are held until the owner approves them. RSVPs are never shown publicly. |
| Counts | `surprise_events` are anonymous daily totals, recorded only when the owner turns counts on and the browser doesn't send Global Privacy Control or Do Not Track. |
| Media | `media_assets` kinds `celebration_image` (re-encoded, metadata removed) and `audio`, in the private `celebration-media` bucket, with a per-plan count limit. Unused celebration photos are purged a day after upload. |
| Voice | `services/voice.py`: Google Cloud Text-to-Speech REST with a server-side key; the person picks language, female/male and speed (no cloning). Charged per synthesis (`voice_tts` meter) and refunded on failure. Recordings (MediaRecorder on web, expo-audio on mobile) and uploads are checked by type, size and magic bytes. |
| Gifts | `digital_gifts` are virtual (flowers, gift box, greeting gift) with a revocable `/g/{slug}` reveal link, optional reveal time and an "opened" flag (skipped under GPC/DNT). `gift_ideas` is one table for wishlists and history. Suggestions come from a fixed catalogue (`services/gift_catalog.py`, no AI); Plus recommendations use the same permission-layered context as greetings and skip gifts already given. No payments, merchants or orders. |
| Muse | New read tool `suggest_gifts` and proposal `create_surprise_page` (a draft, created only on approval, never published). |

## Billing (Phase 7)

| Concern | How it works |
| --- | --- |
| Entitlements | `services/effective_plan.py` is the single source: the live subscription's plan (none → Free), overlaid with unexpired per-account grants from `entitlements` (integer → limit, boolean → feature). Every limit and feature check, contact imports included, goes through it. Monthly allowances are the `credit_ledger` meters (charged before the work, refunded on failure). |
| Subscriptions | One live row per account (unique index). `services/billing.py` activates, refreshes, puts into grace (`past_due` + `grace_until`, default 7 days, with an in-app "billing" notification) and ends subscriptions (notification, audit log). The worker's `billing_lifecycle` job (every 15 min) ends finished grace and cancelled periods and puts paid periods that lapsed without a renewal report into grace. Downgrade never deletes data. |
| Web (Razorpay) | `POST /billing/checkout` creates a Razorpay subscription (plans from the dashboard) and returns only the public key and subscription ID. After Razorpay Checkout, `/billing/razorpay/verify` checks the HMAC signature with the key secret *and* fetches the subscription from Razorpay; Plus is granted only if Razorpay says it's active. `/webhooks/razorpay` (signature-checked, de-duplicated by event ID) handles charges, failures (grace), cancellations and completion. Cancelling sets `cancel_at_cycle_end`. |
| Android (Google Play) | The app buys with Google Play Billing (`expo-iap`), passing an opaque per-account ID as `obfuscatedAccountId`. `/billing/google-play/verify` reads the purchase with the Play Developer API (service-account JWT), checks the product and the account ID, grants Plus and acknowledges the purchase. RTDN Pub/Sub pushes (`/webhooks/google-play?token=`) only say which token changed; the state is re-read from Google. |
| iOS (App Store) | The app buys with StoreKit (`expo-iap`), passing the account UUID as `appAccountToken`. `/billing/app-store/verify` and `/webhooks/app-store` verify the JWS certificate chain up to the configured Apple Root CA - G3 (with Apple's leaf/intermediate OIDs) and the ES256 signature, then check bundle, product and account. Refunds and revocations end Plus. |
| Store-managed | Store subscriptions are cancelled in the store; LLUVIA shows a link and updates from notifications. A second subscription in another store is refused so nobody is billed twice. |
| History | `payments` (unique per provider payment ID, so webhook replays don't duplicate), with receipt numbers for captured payments. Receipts are payment receipts, not GST tax invoices. |
| Premium templates | `template_catalog.py` marks some greeting/card templates premium; Free accounts get them listed as locked (content withheld) and the API refuses to use them. Surprise-page templates follow the same rule. |
| Development | Without Razorpay keys, development gets a simulated checkout (`provider = dev`, `simulated = true`) and lifecycle controls (renew, fail renewal, end). Refused outside development. |

## Advanced experiences (Phase 8)

| Concern | How it works |
| --- | --- |
| Time capsules | `time_capsules` (title, dates, audience) and `time_capsule_items` (letters, photos, recordings, short videos, copied-in memories). Draft → seal (≥ 1 item, opening ≥ 1 hour away; shared capsules get a random link). After sealing nothing changes, and the API withholds items from everyone — owner included — until `unlock_at`; items have no client RLS policy. This is a server rule, **not** cryptographic time-locking. The worker's `notify_unlocks` tells the owner once when a capsule or a letter to your future self opens, without the contents. |
| Together | `collaboration_invites` (token stored as SHA-256 hash, expiry, use cap, revocable) for a surprise page. Invited people post a name, message and optional photo (re-encoded) at `/public/together/{token}` — rate limited, honeypot, page cap; works while the page is a draft. Contributions (`kind = together`) wait for the owner's approval and appear in the page's "From all of us" section. |
| Rituals | `relationship_rituals` each own a recurring Flow `custom_reminder` (weekly days / monthly / yearly). Pausing sets the job to `draft`; deleting cancels it. `ritual_logs` record "done" with an optional note — no streaks. |
| Life Replay | `life_replays` per year hold the entry and memory IDs the person chose from suggestions (favourites, photos, travel/gratitude, signal tags). Vault entries and sealed letters are never suggested or accepted. An optional generated story follows Journal AI's rules (only chosen entries marked "AI may read", memories AI may use) and is stored labelled with its provider. Views: recap, timeline, photo scrapbook; print/PDF via the browser. |
| Recaps | `/contacts/{id}/recap` counts and lists a year's memories, greetings, surprise pages, gifts and rituals for one person (never the diary). An optional story (Plus) uses only memories AI may use for that person. |
| Memory books | `memory_books.chapters` reference entry and memory IDs (never copies), so edits and deletions flow through; a render endpoint resolves them and skips anything no longer usable. Auto-chapters by month from a date range, or from a Life Replay. PDF = the browser's print/save-as-PDF on a print stylesheet (no server PDF engine). Free: 1 book, 20 entries; Plus: 20 books, 500 entries and extra covers/layouts. |
| Video | `media_render_jobs` queue slideshow renders; the worker runs FFmpeg (`services/render.py`: square 1080×1080 H.264 with fades and optional audio) when it's installed, charging the monthly `video_renders` allowance and refunding failures. Short video uploads (≤ 2 min, 50 MB; MP4/MOV/WebM, signature-checked, not transcoded) go into time capsules. |

## Errors

Every API error has the shape `{"error": {"code", "message", "details"}}`. The client maps network
failures to `network_unavailable`, so the UI can show "We can't reach LLUVIA" without guessing.
