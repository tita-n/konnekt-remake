# Runbooks

Operational steps for the pilot. Every command that needs a secret runs as a
GitHub Actions job in the matching environment, or locally with the value in
your shell; never paste a secret into a ticket, chat or commit.

## 1. Database restore

### A. Recent problem (within Neon's 6-hour history)

1. Neon Console → project → **Branches** → the production branch → **Restore**.
2. Choose the timestamp just before the incident. Neon creates a branch at that
   point; it does not overwrite the current branch.
3. Open the restored branch's SQL editor and sanity-check:
   `SELECT count(*) FROM "User";` and
   `SELECT max(finished_at) FROM "_prisma_migrations";`.
4. Point the app at the restored branch: update `DATABASE_URL` (pooled) and
   `DIRECT_URL` (unpooled) in the production Vercel project and in the GitHub
   `production` environment.
5. Redeploy with **Deploy production** using the same release tag.
6. Smoke test, then announce recovery.

### B. Older problem, or Neon project is unavailable

1. Pick the newest dump: `aws s3api list-objects-v2 --bucket "$BUCKET" --prefix daily/ --endpoint-url "$S3_ENDPOINT"`.
2. Create a scratch Neon branch; set `PRODUCTION_RESTORE_DATABASE_URL` to it.
3. Run **Actions → Restore drill** with that branch; confirm PASS.
4. For the real restore, create a fresh production database, run
   `pg_restore --no-owner --no-privileges --dbname "$DATABASE_URL" dump` with the
   decrypted dump, then update the URLs and redeploy.
5. Rotate the database password (the dump contains role definitions but not
   the current password if you use `--no-owner`; rotate anyway).

**Target:** 15–45 minutes for A, 1–3 hours for B.

## 2. Secret rotation

Every secret lives in exactly two places for production: the Vercel project
(Sensitive variable) and the GitHub `production` environment (as a
`PRODUCTION_*` secret). Rotate both, then redeploy. The staging copies are
separate.

| Secret | Where | How to rotate | Effect |
| --- | --- | --- | --- |
| `AUTH_SECRET` | Vercel + GitHub | `openssl rand -base64 48`, replace both, redeploy | All sessions and CSRF tokens become invalid; every user signs in again. Do this during a quiet window. |
| `DATABASE_URL` password | Neon role | Neon → Roles → reset password; update pooled and unpooled URLs | Old connections fail; redeploy. |
| `RESEND_API_KEY` | Resend → API Keys | Create a new key, update, revoke the old one | No user-visible change. |
| `CLOUDINARY_API_SECRET` / key | Cloudinary → API Keys | Create a new key pair, update, revoke old | Old signed URLs fail within their 120-second lifetime. |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash → database | Reset token, update | Rate limiting continues; a brief 429 burst is possible. |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile | Rotate in the widget, update | Login/signup fails closed until both sides match. |
| `ABLY_API_KEY` | Ably → API Keys | Create a new key, update, revoke old | `/api/realtime/token` uses the new key; existing tokens live ≤15 minutes. |
| `VAPID_PRIVATE_KEY` / public | `npm run vapid:keys` | Generate a new pair, update both, redeploy | Every push subscription is invalidated; users must re-enable push. |
| `NOTIFICATION_DISPATCH_SECRET` | GitHub + Vercel | `openssl rand -base64 48`, update the scheduler caller | Scheduler fails closed until updated. |
| `ANNOUNCEMENT_CRON_SECRET` | GitHub + Vercel | `openssl rand -base64 48`, update the caller | Cron fails closed; lazy publishing still works. |
| `SENTRY_AUTH_TOKEN` | Sentry → Auth Tokens | New token, update, revoke old | Only affects the next build's source-map upload. |
| `PRODUCTION_BACKUP_S3_*` | Cloudflare R2 / B2 | Create a new bucket-scoped token, update, revoke old | Backups run with the new token. |
| `PRODUCTION_VERCEL_TOKEN` | Vercel → Tokens | Create a new project-scoped token, update, revoke old | Deploy workflow uses the new token. |
| `RESTORE_AGE_IDENTITY` | `restore-drill` environment only | Re-encrypt is impossible; generate a new key pair for future dumps and keep the old private key until its dumps expire (35 days) | Old dumps need the old key. |

After any rotation, run **Deploy production** (same tag) and the production
smoke test.

## 3. A leaked key

1. **Contain:** revoke the key at the provider first, not after the incident
   review. If it is `AUTH_SECRET`, rotate immediately; every session dies.
2. **Assess:** check the provider's audit/usage logs for the key's activity,
   and `AuditLog` for unusual admin actions in the same window.
3. **Rotate:** follow §2 for that secret, then redeploy.
4. **Notify:** if personal data was accessed, follow the breach process in
   `docs/LEGAL-CHECKLIST.md` and tell your lawyer; do not delay notification to
   investigate indefinitely.
5. **Record:** write a short incident note with what leaked, when, what was
   rotated, and what data may have been seen. Do not paste the secret.

## 4. A compromised admin account

1. As a platform admin: **Platform → Users**, open the account, **Suspend**.
   Suspension revokes sessions immediately.
2. Remove every `RoleAssignment` for that user (university admin, reviewer,
   moderator, officer, official). If it is the last platform admin, create or
   promote another admin first.
3. Review `AuditLog` for the account: `event.remove`, moderation, role grants,
   announcement publishes, university settings. Reverse anything destructive
   (restore removed events where appropriate, reinstate wrongly suspended
   students).
4. Force a password reset and require a new email verification before any
   reinstatement. Do not restore the same roles until the owner confirms.
5. If the account was used to read reports or verification images, treat it as
   a data incident (§3.4).

## 5. Spam or abuse wave

1. Identify the pattern (one account, many accounts, one community).
2. **Kill switch:** Platform → Feature flags → turn off posting for the affected
   university (or globally). Existing content stays readable.
3. Suspend the accounts; remove the content through the moderation queue so the
   audit trail is complete.
4. If it is a raid on one community, suspend the community and remove members.
5. Check rate limits: do not raise them during the wave. If the wave is
   automated, keep Turnstile on and lower the signup cap temporarily.
6. Re-enable features one at a time and watch the queue.

## 6. Harassment report needing escalation

1. Treat it as urgent; do not ask the reporter to repeat details publicly.
2. Preserve evidence: the report row, the reported message ids and the bounded
   context. Do not screenshot more of a private conversation than the reported
   messages and their context.
3. Remove the content and suspend the account if the report is credible. Use
   the normal moderation action so the audit trail exists.
4. If there is a threat to physical safety, tell the reporter to contact the
   police/emergency services and the university's security office, and record
   the university's emergency contact from the Safety page.
5. Escalate to the university admin and, for a platform-level pattern, the
   platform admin. Keep the reporter's identity confidential.
6. Follow up with the reporter through support, not through the reported
   account.

## 7. Data subject request (export or erasure)

The app already implements both:

- **Export:** Settings → Account → **Export my data** (`GET /api/account/export`).
- **Deletion:** Settings → Account → **Delete my account**. The account becomes
  `DELETED_PENDING`, authored message bodies and media are erased immediately,
  and the daily purge erases the remaining identifying fields after 30 days.
  Posts and moderation history remain as a tombstone because other users and
  audit rows reference them.

For a request that arrives by email or support:

1. Verify the requester controls the account (reply from the account email, or
   an in-app support case while signed in). Do not accept an ID photo by email.
2. Export: ask them to use the in-app export; if they cannot sign in, a platform
   admin can confirm the account and send the export through support. Never
   attach a full export to an email if a signed download is available.
3. Erasure: use the in-app deletion. If they cannot sign in, suspend the
   account first, then follow the account-deletion service as a platform admin.
4. Timelines: acknowledge within **3 working days**, complete within **30
   calendar days** (confirm the statutory deadline with your lawyer; the NDPA
   2023 and NDPC guidance govern it). Record the request and completion date in
   the support case.
5. Do not delete backups on request; backups rotate out within 35 days and are
   not used to restore a single user.

## 8. Vendor outages

| Vendor down | What the app does | What you do |
| --- | --- | --- |
| **Vercel** | The site is unreachable. | Check Vercel status; wait, or deploy to a standby only if you have one. The uptime monitor alerts. |
| **Neon** | `/api/health/public` returns 503; reads/writes fail closed with a friendly error. | Check Neon status; do not switch databases unless the outage is prolonged. Use the last backup only for a real data loss, not an outage. |
| **Upstash** | Redis-backed rate limits fail closed (writes may 429); reads continue. | Check Upstash status. Do not disable rate limits. If prolonged, the in-memory limiter is development-only and must not be enabled in production. |
| **Ably** | Realtime push stops; `/api/inbox/sync` polling still delivers messages. | Nothing required for correctness. Set `REALTIME_MODE=polling` only if you need to stop reconnect attempts. |
| **Cloudinary** | New image uploads fail with a generic error; existing images may still load from the CDN. | Pause uploads with the kill switch; ask students to retry later. |
| **Resend** | Emails (verification codes, decisions, invites) fail; the flow reports a retryable error. In-app actions still commit where they do not require email. | Check Resend status. Do not switch to a personal mailbox. Retry from the admin console where offered. |
| **Cloudflare Turnstile** | Login/signup fails closed. | Check Cloudflare status. Never set `TURNSTILE_BYPASS=1` in production. |
| **Sentry** | Nothing user-facing; errors are not reported. | Check Sentry status; logs still exist in Vercel. |
| **Object storage (backups)** | The backup job fails; the deploy workflow refuses without a recent backup. | Check R2/B2 status; run the backup manually once it recovers. Do not deploy until a fresh recovery point exists. |
