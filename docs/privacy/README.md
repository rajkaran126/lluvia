# Privacy (engineering notes)

The user-facing policy is `apps/web/app/privacy/page.tsx`, a **draft** not yet reviewed by
counsel. This page records the engineering commitments the code must keep.

## What is stored (Phases 1–9)

| Data | Where | Notes |
| --- | --- | --- |
| Email, auth identities | Supabase Auth | Managed by Supabase |
| Display name, language, timezone | `profiles` | Editable in Settings |
| Privacy preferences | `user_preferences` | `journal_ai_enabled` **false** by default; `hide_journal_previews` **true** by default |
| Device records | `user_devices` | Name, platform, app version, last seen; user can revoke |
| Plan and usage counters | `subscriptions`, `credit_ledger` | No payment card data, ever |
| Audit events | `audit_logs` | Action and target IDs only; no content (imports log counts, not people) |
| People in your Circle | `contacts`, `contact_preferences`, `contact_groups`, `contact_group_members` | Names, numbers, emails, relationship, notes, interests. Private to you; the people themselves are never contacted |
| Occasions | `occasions` | Title, date (year optional), repeat rule, notes |
| Where a contact came from | `contact_source_links` | Source type and the phone's contact ID, so a re-import can recognise people |
| Import history | `contact_import_batches`, `contact_import_items` | Counts, and per person only the name and which fields were imported — not their numbers or emails |
| "Not the same person" choices | `contact_duplicate_dismissals` | A pair of contact IDs |
| Retry keys | `idempotency_keys` | The response to a create/import/merge, so a retry can't duplicate. Not readable by clients |

| Diary entries | `journal_entries` | Standard entries: title, body, tags, type, date, flags. Vault entries: the same row holds only ciphertext for the title, body, tags, letter recipient and transcripts; date, type, favourite/pin, sealing time and counts stay visible |
| Notebooks and categories | `journals`, `journal_categories` | Names only |
| Photos and voice notes | `journal_attachments` + private `journal-media` bucket | Photos are re-encoded (EXIF/GPS removed). Voice notes are stored as uploaded. Vault files are encrypted on the device; the server stores ciphertext and the file size |
| Moods | `mood_records` | What the person chose: mood, optional intensity, label and note. Never scored or interpreted |
| Vault keys | `vault_keys` | The Vault key wrapped by the passphrase and by the recovery code, plus KDF parameters. Neither secret is ever sent to LLUVIA |
| Greetings and their history | `greetings`, `greeting_versions` | Text, settings, recipient name, which provider wrote each version |
| Templates and cards | `templates`, `cards`, `media_assets` + private card bucket | Card designs; card photos are re-encoded (metadata removed) |
| Schedules and delivery history | `scheduled_jobs`, `deliveries`, `delivery_attempts` | Recipient address for automated sends, statuses, provider message IDs, error codes |
| Notifications | `notifications` | Read ones deleted after 180 days, unread after 365 |
| WhatsApp agreements | `recipient_consents` | The recipient's number, status and dates; the link token is stored only as a hash |
| Opt-outs | `channel_opt_outs` | A hash of the address that unsubscribed, so it is never emailed again |
| Push tokens | `device_push_tokens` | One Expo token per device, only after the person turns push on |

### On the person's devices

| Where | What | Protection |
| --- | --- | --- |
| Web, IndexedDB `lluvia-journal` | Unsynced entries, moods and queued files | Browser profile only; standard drafts are **not** encrypted at rest. Vault drafts and files are queued as ciphertext |
| Web, service worker cache | Built JS/CSS and journal page shells | No API responses or diary content. Deleted on sign-out |
| Phone, `journal/outbox.bin` | Unsynced entries, moods and the file queue | XChaCha20-Poly1305 with a random key in the Keychain / Keystore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`) |
| Phone, `journal/uploads/` | Queued photos and voice notes | App sandbox. Vault files are ciphertext; standard files are plain until they upload, then deleted |
| Phone, cache `vault-view/` | Decrypted Vault files being viewed | Deleted when the Vault locks |
| Phone, SecureStore | Optional biometric copy of the Vault key; journal-lock flag | Released by the OS only after biometric authentication |

Everything above is removed on sign-out, and the phone's Journal privacy screen can remove it at any time.

## Contact import rules

- **Explain, then ask.** The phone permission prompt only appears after LLUVIA explains what it will
  read and why. Nothing is read before the person agrees.
- **Only who you pick.** On mobile, the address book is read on the device to show the list; only
  the people ticked are sent to LLUVIA. Nobody is pre-selected. On the web, the browser Contact
  Picker (where supported) and file uploads work the same way.
- **Read only.** Android's `WRITE_CONTACTS` permission is removed from the build; LLUVIA never
  changes the phone's address book.
- **No photos** are imported (vCard `PHOTO` and `NOTE` are ignored).
- **Preview before saving.** Duplicates are shown, details are added to existing people only where
  missing, and nothing is written until the person confirms.
- Deleted contacts disappear immediately and are permanently erased by the worker within 30 days.
- AI permissions per person default to **nothing allowed** (`ai_context_allowed` off, no fields).

## Commitments the code must keep

1. **Say exactly what the encryption is.** Standard data is protected by RLS, TLS in transit and
   encryption at rest by the provider. This is **not** end-to-end encryption, and no copy may
   say it is. Only the Private Vault is client-side encrypted, and the UI lists what its server can
   still see (date, type, flags, sealing time, file sizes). Never claim an audit that hasn't happened.
2. **Journal AI is opt-in.** Default off. It only processes entries the user marked "AI may read
   this entry". Vault content is never read, indexed or stored by the server. The person can choose
   to send decrypted Vault text for a single Journal AI request after a warning; it is used for that
   request and discarded. Keeping a Vault excerpt as a memory stores that excerpt outside the Vault,
   and the UI says so before saving.
3. **Privacy is never paywalled.** Privacy settings, security, export and deletion are available on
   every plan.
4. **No advertising, no data sales, no training on diaries.**
5. **No social features.** Nothing is public: no feeds, no followers.
6. **Importing a contact is not consent to message them.** Automated delivery needs the recipient's
   consent and an official provider channel (Phase 4+).
7. **Demo data is fictional** and labelled as demo in the UI and the API (`is_demo_data`).

## Operations and staff access (Phase 9)

- Staff see aggregates and account metadata (name, plan, subscription, usage counts, storage totals, devices
  count). There is no staff path to diary entries, Vault data, letters, moods, memories, private media, AI
  conversations, greeting text or recipient addresses. Opening an account is audited.
- Failed-delivery diagnostics show channel and provider error only, not the recipient or the message.
- Abuse reports store the reason, optional details and an optional reply address the reporter chooses to give.
  The page owner is told a link was taken down, never who reported it. Resolved reports are deleted after a year;
  the audit log after two years.
- Logs and metrics contain no content, no query strings and no raw addresses (callers are hashed).
- Retention periods are listed in [docs/operations/runbook.md](../operations/runbook.md).

## Deletion and export

- Deletion: available today on web (Settings → Delete account), on every plan. It cascades through
  every user-owned table.
- Export: on every plan, from web Settings. The diary export has Markdown and JSON, with or without
  media; the account export has everything, including greetings, cards, schedules, delivery
  history, notifications and card photos (`wishes.json`, `card-images/`). Vault content stays encrypted inside both, together
  with the wrapped key, so only the passphrase or recovery code opens it.
- Deleting a diary entry wipes its words and files immediately; the empty tombstone is purged after
  30 days.

## Wishes and Flow rules

- **What reaches an AI provider:** the greeting settings, the recipient's name, only the contact
  details the person allowed for AI on that contact, and notes typed for that greeting. Never the
  diary, Vault, or other contacts.
- **Sample text is never called AI.** Development output is labelled "Development sample text".
- **Nobody is messaged without the person's action.** Manual sharing opens the person's own app.
  Automated email and WhatsApp are Plus features the person schedules; repeating sends ask for
  approval each time by default.
- **WhatsApp consent:** automated WhatsApp messages come from LLUVIA's business number only after
  the recipient agrees by sending `JOIN <code>` from their own number. LLUVIA never messages them to ask.
- **Email recipients** can unsubscribe with one click; the address is then blocked for good.
- **Push previews** are hidden by default ("You have a new reminder.").
- **Statuses are literal:** "Accepted by provider" is not "Delivered"; simulated sends are labelled.

## Journal rules

- **Moods are self-reported only.** No scores, diagnoses, risk flags or clinical language. They don't
  influence suggestions.
- **No guilt mechanics.** No streaks, no "you missed a day" messages. Writing reminders are opt-in
  and their notifications never contain diary text.
- **Letters:** unsent letters are never sent. Future letters are held closed by the server until
  their date; this is access control, not a cryptographic time-lock, and the UI says so before sealing.
- **On This Day** can be turned off, and individual entries and dates can be excluded.
- **Journal AI** needs the global setting *and* a per-entry opt-in, both off by default. Turning the
  global setting off deletes every diary search index for the account; turning an entry's opt-in off
  deletes that entry's index. Sealed letters are never read by AI.

## Advanced experiences rules (Phase 8)

- **Time capsules stay closed** until their opening time, even to their owner, through the API. Because this
  is a server rule rather than encryption, the app says that someone with database access could read them.
  Opening notifications never include the contents.
- **Together invitations** are links you hand out; contributors give a name and what they choose to share.
  Their photos have location data removed, and nothing appears until the page owner approves it.
- **Life Replay, recaps and memory books only use what you choose.** Vault entries and unopened letters are
  never suggested or included. Recaps use what you saved about a person, never the diary. Generated stories
  are optional, labelled, and follow Journal AI's per-entry permissions.
- **Rituals** have no streaks or "you missed it" messages.
- **Export** includes capsules (opened or not), rituals, replays, books and slideshow videos.

## Billing rules (Phase 7)

- **LLUVIA never sees card, UPI or bank details.** Razorpay, Google Play and Apple handle payment; LLUVIA keeps
  only the subscription state and a payment history (amount, date, status, method name, provider IDs).
- **Downgrading never deletes anything.** When Plus ends, everything stays readable, editable, exportable and
  deletable; only adding beyond Free's limits is blocked. Failed renewals get a grace period first.
- **Privacy, security, export and deletion are on every plan.**
- **Store purchases are tied to one account** with an opaque ID (Google) or the account UUID (Apple) — no email
  or name is sent to the stores by LLUVIA.
- **Export** includes subscriptions and billing history in `account.json`.

## Celebration rules (Phase 6)

- **Public pages show only what the owner put on them.** Choosing a person for a page or gift never puts
  their contact details on it; memories and greetings are copied in only when the owner picks them.
- **Links are private, not secret-proof.** Anyone with a link can open it (plus the password, if set).
  Links can be replaced (the old one stops working), pages unpublished, and pages and gifts can expire.
  Public pages are never indexed. Link previews say only "A surprise for you" unless the owner changes it.
- **Visitors aren't tracked.** No cookies or IP addresses are stored. Rate limiting uses a salted hash of
  the address in short-lived counters. Counts are anonymous daily totals, off by default, disclosed on
  the page, and skipped for browsers that send Global Privacy Control or Do Not Track. A gift's "opened"
  flag is disclosed on the gift page and also skipped under GPC/DNT.
- **Visitor messages wait for approval;** RSVPs are seen only by the owner. Owners can delete either.
- **Quiz and treasure-hunt answers are part of the page** and the editor says they aren't secret.
- **Microphone use for candles** is optional, needs the browser's permission, is analysed locally and
  never recorded; a button always works instead.
- **Voice:** no voice cloning. Music uploads need the owner to confirm they may share it.
- **No money.** Virtual gifts are animations; LLUVIA doesn't sell, buy or deliver gifts.
- **Export** includes `celebrations.json` and the photos and audio (password hashes and link slugs are left out).

## Intelligence rules (Phase 5)

- **Memories are only what the person adds or approves.** Nothing is extracted from the diary
  automatically: the person chooses the exact excerpt to keep, and that choice is recorded.
- **Two switches for memories in AI:** the account-wide "Let AI use my memories" and each memory's
  "AI may use this". Memories about a person are also covered by that person's AI permission.
- **Greetings never read the diary.** The composer shows exactly what was used (`context_used`).
- **Muse proposes, the person decides.** Muse can look things up, but anything that changes data
  waits for approval, and it never sends messages to anyone.
- **Generated is not recorded.** Journal AI shows what the diary says (with links to entries)
  separately from what the AI wrote.
- **Search indexes are derived data.** They are never exported (they're rebuilt), never readable by
  the client, and are deleted with the memory or entry, or when permission is withdrawn.
- **Export:** the account export includes `intelligence.json` (memories with sources, writing style,
  Muse conversations and proposals, saved reflections).
- **Development stand-ins are labelled.** Without a provider, search by meaning says it matches shared
  words, and the assistant says "Development assistant (not AI)".
