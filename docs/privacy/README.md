# Privacy (engineering notes)

The user-facing policy is `apps/web/app/privacy/page.tsx`, a **draft** not yet reviewed by
counsel. This page records the engineering commitments the code must keep.

## What is stored (Phases 1–2)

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

Journal tables are added with the Journal (Phase 3).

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
- Muse permissions per person default to **nothing allowed**. Muse doesn't exist yet; the choices
  are stored now so they apply from day one.

## Commitments the code must keep

1. **Say exactly what the encryption is.** Standard data is protected by RLS, TLS in transit and
   encryption at rest by the provider. This is **not** end-to-end encryption, and no copy may
   say it is. Only the Private Vault (Phase 3) is client-side encrypted.
2. **Journal AI is opt-in.** Default off. It only processes entries the user selects. Vault content
   is never processed server-side.
3. **Privacy is never paywalled.** Privacy settings, security, export and deletion are available on
   every plan.
4. **No advertising, no data sales, no training on diaries.**
5. **No social features.** Nothing is public: no feeds, no followers.
6. **Importing a contact is not consent to message them.** Automated delivery needs the recipient's
   consent and an official provider channel (Phase 4+).
7. **Demo data is fictional** and labelled as demo in the UI and the API (`is_demo_data`).

## Deletion and export

- Deletion: available today on web (Settings → Delete account), on every plan. It cascades through
  every user-owned table.
- Export: not built yet. It arrives with the Journal (Phase 3), on every plan.
