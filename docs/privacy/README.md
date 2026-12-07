# Privacy (engineering notes)

The user-facing policy is `apps/web/app/privacy/page.tsx`, a **draft** not yet reviewed by
counsel. This page records the engineering commitments the code must keep.

## What Phase 1 stores

| Data | Where | Notes |
| --- | --- | --- |
| Email, auth identities | Supabase Auth | Managed by Supabase |
| Display name, language, timezone | `profiles` | Editable in Settings |
| Privacy preferences | `user_preferences` | `journal_ai_enabled` **false** by default; `hide_journal_previews` **true** by default |
| Device records | `user_devices` | Name, platform, app version, last seen; user can revoke |
| Plan and usage counters | `subscriptions`, `credit_ledger` | No payment card data, ever |
| Audit events | `audit_logs` | Action and target IDs only; no content |

Contact and occasion tables are in the schema, but only the demo seed writes to them in Phase 1.
Journal tables are added with the Journal (Phase 3).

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
