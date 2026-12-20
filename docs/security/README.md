# Security

## Authentication

- Identities and sessions belong to **Supabase Auth**. The web server validates sessions with
  `getUser()` (round-trip to Auth), never `getSession()` alone.
- The **API** verifies every bearer token. It accepts HS256 with `SUPABASE_JWT_SECRET`, or
  ES256/RS256 through the project JWKS (`SUPABASE_URL`). The audience must be `authenticated`.
- Web: `/app/*` and `/onboarding` are guarded by `proxy.ts`. The OAuth/email callback only
  redirects to same-site relative paths (prevents open redirects).
- Mobile: tokens are stored in SecureStore (Keychain / Android Keystore), never AsyncStorage.

## Dev-only paths (and how they are fenced)

| Path | Fence |
| --- | --- |
| `dev-<uuid>` bearer tokens (`AUTH_DEV_BYPASS`) | Settings validation **refuses to start** the API if enabled while `APP_ENV` is not `development`/`test` |
| SQLite auto-schema + demo seed (`DEV_AUTO_SEED`) | Same startup check; SQLite only |
| Web/mobile demo mode | Only when Supabase is **not** configured; uses the dev token above, so a production API rejects it |
| `supabase/seed/seed.sql` (demo user) | For local Supabase only; header says so; credentials are fictional |
| Sample-text AI generator, email outbox, simulated WhatsApp, consent "agree" page | Selected only when `APP_ENV` is development and no real provider is configured; every result is flagged `simulated`. Production reports the channel as unavailable instead |
| Development link-signing and media secrets | Random per process in development; outside it, unsubscribe links need `LINK_SIGNING_SECRET` or email refuses to send |

## Authorisation: Row-Level Security

RLS is enabled on **every** table in `public`. Policies give users their own rows only:

- Profiles, preferences, devices and occasions: owner only.
- Contacts: clients can read and update their own, but **cannot insert**. Creation goes through the
  API, which enforces plan limits.
- Subscriptions, entitlements, credit ledger: read-only for the owner. Only the server writes them,
  so a client cannot upgrade itself.
- Circle tables (groups, members, preferences, source links, imports, duplicate dismissals): owner
  only. Occasions and group memberships are also checked against contact ownership, so nobody can
  attach an occasion to someone else's contact.
- Idempotency keys and audit logs: no client policies at all.
- Feature flags: readable by signed-in users.

`pnpm db:check` proves these properties on an embedded Postgres in CI.

## Secrets

- `SUPABASE_SERVICE_ROLE_KEY` is read by the API only (account deletion through the Admin API).
  It must never appear in web (`NEXT_PUBLIC_*`) or mobile (`EXPO_PUBLIC_*`) env. Those are bundled
  into client code.
- AI (Gemini, Groq), email (Resend), WhatsApp (Meta) and push (Expo) keys are read by the API only,
  from `apps/api/.env` / Secret Manager. None is ever exposed to web or mobile. Payment keys are
  reserved names; nothing reads them yet.
- `.env*` files are git-ignored. Only `*.env.example` files with empty values are committed.
- In production, load secrets from Secret Manager into Cloud Run, not from files.

## Account deletion

`DELETE /api/v1/me` requires the body `{"confirm": "DELETE MY ACCOUNT"}`. With the service-role
key, it deletes the Supabase auth user, which cascades to every row. Without it (local), it deletes
the profile, which also cascades. An audit row is kept that has no actor and no personal content.

## Uploads

Contact files (`POST /contacts/imports/parse`) are read into memory and rejected above 2 MB; only
the first 2,000 people are read (with a warning). They are parsed as text only (CSV / vCard),
decoded as UTF-8 or UTF-16 with a Latin-1 fallback, and never written to disk or storage. Photos
and free-text notes inside vCards are ignored.

## Journal media

`POST /journal/entries/{id}/attachments` accepts photos (JPEG, PNG, WebP, HEIC/HEIF, GIF; 25 MB)
and voice notes (50 MB, 30 minutes), checked by declared type **and** magic bytes. Photos are
decoded and re-encoded with Pillow, which drops EXIF/XMP/IPTC; voice notes aren't re-encoded.
Storage is counted against the plan quota before writing. Files are fetched only through signed
URLs that expire after 30 minutes (HMAC with `MEDIA_SIGNING_SECRET` for the dev file store;
Supabase Storage signed URLs in production). The bucket has no client policies: only the API,
with the service-role key, reads or writes it. Outside development the API refuses uploads unless
Supabase Storage is configured.

## Private Vault

- Client-side only: `packages/vault-crypto` (XChaCha20-Poly1305 from `@noble/ciphers`; scrypt and
  HKDF-SHA256 from `@noble/hashes`). No custom primitives. Associated data binds each ciphertext to
  its entry or file ID.
- The passphrase (minimum 10 characters, NFKC-normalised) and the recovery code never leave the
  device. The server can't decrypt, reset or recover a Vault; "erase" deletes the Vault and its
  entries after a typed confirmation.
- The key is kept in memory only while unlocked, and wiped on lock, auto-lock, sign-out and (on the
  phone) when the app leaves the foreground. Biometric unlock on the phone keeps a copy in
  SecureStore behind `requireAuthentication`; biometrics guard that copy, they don't derive the key.
- Vault content is excluded from every server-side process (search, previews, On This Day text,
  AI). Server-side search matches only standard entries.
- **No independent review** of this design or its use of the libraries has been done yet. Don't
  describe it as audited.

## Device-side journal storage

- Web: unsynced drafts live in IndexedDB and are not encrypted at rest (Vault drafts are). Sign-out
  clears IndexedDB, session-held Vault secrets and the service-worker caches.
- Phone: the outbox is encrypted under a device key in the Keychain / Keystore; the optional journal
  lock (expo-local-authentication) hides journal screens but doesn't change storage.

## CORS

The API allows only the origins in `CORS_ORIGINS`. Auth is by bearer token, not cookies, so
credentials mode is off.

## Webhooks and public links (Phase 4)

- Resend webhooks: Svix signature (HMAC-SHA256) and a 5-minute timestamp window; event IDs are stored
  so replays are ignored.
- WhatsApp webhooks: `X-Hub-Signature-256` checked with the app secret; the verify handshake uses a
  constant-time comparison.
- `POST /internal/flow/tick`: off unless `FLOW_TICK_SECRET` is set; bearer secret required.
- Unsubscribe links are HMAC-signed and carry no account information. Consent links are random
  tokens stored only as SHA-256 hashes, expire after 30 days, and show only a masked number.
- Card photo uploads: JPEG/PNG/WebP only, re-encoded (metadata stripped), per-plan count limit;
  a card may only reference its owner's images.

## Advanced experiences (Phase 8)

- Sealed capsule contents are withheld by the API and have no client RLS read policy; capsule links are 128-bit
  random slugs and are removed when the capsule is deleted.
- Together invite tokens are 192-bit random, stored only as SHA-256 hashes, expire, have a use cap and can be
  revoked; contributions are rate limited, size-checked and re-encoded, and moderated before display.
- Videos are type- and signature-checked and capped at 50 MB; slideshow rendering runs FFmpeg as a subprocess
  with an argument list (no shell), a 5-minute timeout and only the owner's own media as input.

## Billing (Phase 7)

- Paid status is granted only by the server after verification: Razorpay checkout signature (HMAC-SHA256 with
  the key secret) plus a server-side fetch of the subscription; Razorpay webhooks signed with the webhook secret;
  Google Play purchases read from the Play Developer API with a service account; App Store JWS verified up to
  Apple Root CA - G3. A client claiming success is never enough. Webhook events are de-duplicated.
- Purchases are bound to the buying account (obfuscated account ID / appAccountToken) and can't be claimed by
  another account. Clients have no RLS write access to subscriptions, payments or checkouts.
- Secrets (`RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, the Play service-account key, `GOOGLE_PLAY_RTDN_TOKEN`)
  are server-only. The simulated checkout and its lifecycle controls are refused outside development.

## Public celebration pages (Phase 6)

- Pages are a structured, validated document rendered as text — no user HTML or scripts. Map links must be
  `https://` and open with `rel="noopener noreferrer nofollow"`.
- Public slugs are 128-bit random; replacing a link invalidates the old slug and all access tokens.
  Page passwords are hashed with scrypt; unlock attempts are limited to 8 per 15 minutes per page and client.
  Access and preview tokens are HMAC-signed with `LINK_SIGNING_SECRET`, expire, and are bound to the page
  (and the password version).
- Visitor writes are limited to 5 per hour per page and client, capped at 500 per page, and screened by a
  honeypot. Signed media URLs are issued only for media the published document references.
- Responses are `noindex` and `no-store`.

## AI and prompt safety (Phase 5)

- Everything passed to a model (diary text, memories, notes, style examples, tool results) is wrapped
  as data in tagged blocks, and system prompts say text inside them is information, not instructions.
- Model output is parsed into strict schemas. Muse tool calls are validated (unknown tools, bad
  arguments and IDs the person doesn't own are rejected), limited to 4 steps × 3 calls, and every
  data-changing call becomes a proposal that the person must approve; approval re-checks ownership,
  plan and permissions. Journal AI citations are filtered to entries the AI was allowed to read.
- Embedding tables have no client RLS policy; only the API reads them.
- Provider keys (`GEMINI_API_KEY`, `GROQ_API_KEY`) are server-only.

## Production hardening (Phase 9)

- **Startup guard:** in `staging`/`production` the API refuses to start with SQLite, without sign-in
  verification, without 32+ character `MEDIA_SIGNING_SECRET`/`LINK_SIGNING_SECRET`, or with non-https CORS
  origins.
- **HTTP headers (API):** `X-Request-ID` on every response (a valid incoming id is echoed, anything else is
  replaced), `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a restrictive
  `Permissions-Policy`, `Cache-Control: no-store` on API responses, HSTS outside development.
- **HTTP headers (web):** a Content-Security-Policy that allows only the site, the LLUVIA API and its media,
  Supabase and Razorpay Checkout; `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`. Inline
  scripts are allowed because Next.js needs them (a nonce-based policy is a later improvement). Plus `nosniff`,
  `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` (camera/microphone for this site only), HSTS in
  production, no `X-Powered-By`, and `no-store` on signed-in and staff pages.
- **Rate limiting:** every API request counts against a per-minute sliding window (signed-in callers by hashed
  token, others by hashed address; 300/min and 120/min by default; health checks and signed media exempt),
  returning `429` with `Retry-After`. The window is per instance, so the effective limit grows with the number of
  Cloud Run instances — put Cloud Armor in front for a hard global limit. Stricter, shared limits for public
  endpoints (page passwords, messages, Together, reports) are kept in the database.
- **Client addresses:** `X-Forwarded-For` is read from the right, trusting exactly `FORWARDED_HOPS` proxies
  (1 on Cloud Run), so a client can't forge its address by sending the header itself.
- **Logs:** JSON lines with the route template (never the raw path's ids or the query string, where signed URLs
  and tokens live), status, duration, request id and a hashed caller. No headers or bodies.
- **Staff access:** roles are granted only from the command line; the admin API returns 404 to non-staff, 403
  for actions above the caller's role, has no content endpoints, and audits account views and every change.
- **Abuse reports and takedowns:** anyone with a public link can report it (rate limited, honeypot). A takedown
  makes the link stop working for everyone and blocks the owner from republishing; only staff can restore it.
- **Monitoring endpoints:** `/api/v1/internal/metrics` is off unless `METRICS_TOKEN` is set and compares the
  token in constant time; `/api/v1/internal/ready` reveals only ok/stale states.
- **Deploys:** keyless (Workload Identity Federation limited to this repository), least-privilege service
  accounts, secrets only in Secret Manager (mounted per environment), the API is smoke-tested before it receives
  traffic. CI builds the container and runs browser tests with an automated accessibility scan.

## Not yet in place

- An external review of the Private Vault cryptography.

- Supabase Auth's own rate limits and CAPTCHA settings need configuring on the hosted project (sign-in and
  sign-up are handled by Supabase, not this API).
- A nonce-based CSP without `'unsafe-inline'` scripts.
- Dependency and container vulnerability scanning in CI (Dependabot / `pip-audit` / image scanning).
- A real penetration test or Supabase security advisor run against a live project.
- Confirming on staging that Cloud Run appends exactly one `X-Forwarded-For` entry (check the access log's
  hashed caller changes per client and not per request).
- Adversarial (prompt-injection) testing of Muse and Journal AI against a real model. The safeguards
  above are tested with the development stand-in and mocked providers only.
