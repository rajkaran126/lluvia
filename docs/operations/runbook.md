# Operations runbook

For people running LLUVIA in staging or production. Deployment, rollback and backups are in
[docs/deployment](../deployment/README.md).

## Ground rules for staff

- The admin area (`/admin`) shows aggregates and account **metadata** only. It has no way to read diary entries,
  Vault data, letters, moods, memories, private media, AI conversations, greeting text or recipient addresses —
  and staff must not try to obtain them another way (for example by querying the database directly) except to
  comply with a legal order reviewed by counsel. Opening an account's details is recorded in the audit log.
- Roles: `support` (read the admin area, resolve reports) and `admin` (also feature flags and per-account grants).
  Roles are granted and removed only with `python -m app.staff`, and each change is audited.
- Never paste secrets, tokens, recovery codes or a person's content into tickets or chat. Ask people for the
  `X-Request-ID` (or the time and what they did), not screenshots of private entries.

## Alerts

| Alert | Meaning | First steps |
|---|---|---|
| API down | `/api/v1/health` failing | Cloud Run → `lluvia-api-<env>` → logs. Database errors: check Supabase status and connection limits. Bad release: `rollback.sh`. |
| Worker stopped | No worker job finished for 30 min: reminders and deliveries aren't going out | Cloud Run → Jobs → `lluvia-worker-<env>-frequent` → executions. Check Cloud Scheduler triggers are enabled. Run once by hand: `gcloud run jobs execute lluvia-worker-<env>-frequent`. |
| API errors | More than 20 5xx responses in 5 minutes | Logs filtered by `jsonPayload.status>=500`; group by `path`. Use the request id to find the stack trace. |
| Budget | Spending passed a threshold | Billing → reports by service. Usual suspects: AI tokens, TTS, Cloud Run min instances, egress of media. |

## Common tasks

**A delivery didn't arrive.** Admin → Jobs & deliveries → failed deliveries show the channel, error code and
attempts. Provider errors (e.g. WhatsApp template not approved, email bounced) are fixed at the provider; the
person can resend from Flow. LLUVIA never retries a delivery that the provider accepted.

**A payment went through but the account is still Free.** Admin → Accounts → the account → Subscription. Check
the provider dashboard for the payment/purchase and the webhook delivery log (Razorpay → Webhooks; Play
Console → Monetisation setup → RTDN; App Store Connect → notifications). Webhook signatures failing usually means a
rotated or wrong webhook secret. As a stop-gap an admin can add a time-limited grant (e.g. `contacts` = 500 until
the period end) with a note; then fix the webhook.

**An abuse report.** Admin → Reports. Open the reported link (it's public to anyone holding it). Take down if it
breaks the terms: the link stops working for everyone, the owner gets a notice without the reporter's details,
and only staff can restore it. Dismiss otherwise. If the report involves a risk to someone's safety or illegal
content (especially anything involving minors), escalate immediately to the designated grievance officer and
follow the legal process; don't delete evidence.

**A data export or deletion request.** People do both themselves (Settings → Export / Delete account), on every
plan. If someone can't sign in, verify their identity through the sign-in provider (password reset) rather than
by asking for personal details; staff can't export someone else's content.

**Rotating a secret.** Add a new version in Secret Manager, redeploy (the services read `:latest` at start), then
disable the old version. For `MEDIA_SIGNING_SECRET`, existing signed media links stop working (they're short-lived
anyway). For `LINK_SIGNING_SECRET`, outstanding unsubscribe/consent links and hashed rate-limit keys reset —
rotate only if it leaked.

**Turning a feature off quickly.** Admin → Feature flags (admin role). `public_reports` disables reporting;
`maintenance_banner` is reserved for a maintenance notice. Unfinished features stay off.

**A worker job keeps failing.** Logs for the job show `job failed` with the job name and a stack trace. One
failing job doesn't block the others. Fix and redeploy; the work is idempotent and catches up on the next run.

## Data retention (what the worker deletes automatically)

| Data | Kept |
|---|---|
| Deleted diary entries | Words and files wiped immediately; the empty tombstone (for device sync) is purged after 30 days |
| Deleted contacts and occasions | Hidden immediately; permanently removed after 30 days |
| Read notifications / unread notifications | 180 days / 1 year |
| Webhook delivery ids (replay protection) | 30 days |
| Rate-limit counters | Pruned hourly |
| Resolved abuse reports | 1 year after resolution |
| Audit log | 2 years |
| Orphaned card and celebration images | 1 day |
| Database backups | Per Supabase plan (see deployment) |
