# Retention schedule

What Konnekt keeps, for how long, and what enforces it. This is the engineering
view; `content/legal/privacy.md` is the student-facing promise and
`docs/LEGAL-REVIEW.md` lists what a lawyer still has to confirm.

Where the last column says **not automated**, the row is a target. Do not quote
it to a regulator or a student until the job exists; the pilot report lists
these as manual or open items.

| Data | Where | Kept | Enforcement |
| --- | --- | --- | --- |
| Account (name, username, email hash, password hash, profile) | `User` | Until deletion, then 30 days of grace | Enforced: deletion sets `DELETED_PENDING` and `purgeAfter` +30 days; `purgeAccount` runs from the notification cron. |
| Student ID / registration image | Cloudinary `authenticated`, private-media in dev | Deleted when the verification request is decided | Enforced: decision deletes the asset and nulls the reference in one transaction. |
| Matric number, department, level | `User` | Life of the account | Enforced by the account purge. |
| Sessions | `Session` | Until expiry or revocation, then removed with the account | Enforced on logout, suspension, role change and account purge. Expired rows are **not** swept on a schedule (not automated). |
| Email codes and password-reset tokens | `EmailCode`, `PasswordResetToken` | Minutes; single use | Enforced by expiry checks and consumption. Old rows are removed with the account; no periodic sweep (not automated). |
| Signup drafts (pre-account proof) | `SignupDraft` | 24 hours | Enforced by the expiry check on read and consumption. Old rows are **not** swept on a schedule (not automated). |
| Notifications | `Notification` | 30 days | Enforced: `purgeNotificationData` deletes expired rows on every cron run. |
| Delivered notification outbox | `NotificationOutbox` | 7 days after processing | Enforced by the same purge. |
| Push delivery counters and budgets | `PushDelivery`, `PushBudget` | 90 days | Enforced by the same purge. |
| Real-user performance aggregates | `PerformanceAggregate` | 30 days | Enforced on aggregate writes. |
| Audit log | `AuditLog` | Life of the service | Enforced: append-only trigger; deleted only with the whole database. Contains ids, actions and counts, never names or content. |
| Reports and moderation actions | `Report`, `ModerationAction` | Life of the account or the reported content | No separate expiry. Removing content keeps the moderation record. |
| Support cases | `SupportCase` | Until resolved plus a review period | **Not automated.** Treat as life of the service; add a purge only after the pilot when the review period is agreed. |
| Messages | `Message`, attachments | Life of the conversation | Deleted with the account that owns the row or when a conversation is deleted. No separate expiry. |
| Backups | Encrypted object storage | 7 daily, 4 weekly | Enforced by `backup-retention.mjs`. The age private key stays offline. |
| Sentry events | Sentry | 30 days (free plan default) | Configured in Sentry, not in this repo. Scrub rules are in `docs/OBSERVABILITY.md`. |
| Vercel and Neon logs | Providers | Provider default (hours to days) | Provider setting; do not raise it without a reason. |

## Deletion and export

A student can export their data from `/account/settings` and request deletion
from the same page. Deletion is a 30-day grace period: signing in during it
restores the account, and after it the purge removes the account and the rows
listed above in one batch. Audit rows stay, with the actor id intact, because
the log is the accountability record and contains no personal data beyond ids.

## What a pilot must not do

- Keep ID images "just in case". They are deleted on decision, including on rejection.
- Copy production rows into staging. Use the schema-only path in `docs/STAGING.md`.
- Extend the audit log's retention to satisfy curiosity. It is not an analytics source.
