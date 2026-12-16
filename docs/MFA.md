# Admin two-factor authentication

Platform admins, university admins, reviewers and moderators must hold a TOTP
(authenticator app) second factor before they can open **any** admin surface.
There is no "skip for now".

## Enrolment

1. The first admin page visit redirects to `/mfa/enrol`.
2. Scan/enter the shown key in an authenticator app (or open the `otpauth://`
   link on a phone).
3. Enter one code to confirm. The account is marked confirmed and **ten
   single-use recovery codes are shown once** — save them; only their hashes
   are stored.
4. The current session is marked verified (12-hour admin window). Later
   sessions ask for a code at `/mfa`.

The pending secret resumes on refresh; "start over" discards it. The secret is
sealed at rest with AES-256-GCM under a key derived from `AUTH_SECRET`, so a
database dump alone cannot mint codes. **Rotating `AUTH_SECRET` invalidates all
enrolments** — every admin must re-enrol afterwards.

## Verification

- `/mfa` accepts the current 6-digit code (one step of clock drift allowed) or
  one unused recovery code (case/dash-insensitive).
- Failed attempts are rate limited per user and IP (5 per 10 minutes) and
  written to the audit log as `mfa.verify_failed`; success is `mfa.verified`.
- Recovery codes are consumed in a conditional update, so a replay or two
  concurrent uses fail; remaining count is shown on the page.

## Step-up re-verification

Sensitive actions need a code from the **last 10 minutes**, not merely a
session that passed MFA earlier. If stale, the action sends the admin to
`/mfa?stepUp=1` and returns them to the page; they re-submit the action.

| Action | Where |
| --- | --- |
| Suspend / reinstate a student or account | `studentStatusAction`, `platformUserStatusAction` |
| Grant / revoke / invite admin roles and officers | `platformGrantRoleAction`, `platformRevokeRoleAction`, `inviteTeamAction`, `revokeRoleAction`, `assignOfficerAction`, `removeOfficerAction` |
| Kill switches and campus controls | `setControlsAction`, `setUniversityBrakesAction`, `setStatusAction`, `updateFeaturesAction` |
| ID card photo access | `GET /api/admin/verification/[id]/image` (returns 403 with `verifyAt` until fresh) |

Verification decisions, academic tree edits and ordinary reads need MFA but
not step-up.

## Break-glass recovery

If an admin loses both their device and recovery codes, the **guarded
`admin-recovery.yml` workflow** resets them. It is the only reset path and
works in both `staging` and `production`: choose the environment in the
workflow, which uses that GitHub environment's secrets (`DIRECT_URL`) and the
same approval issue gate as deploys (`DEPLOY_APPROVERS`, one-time code,
30-minute window, approve comment) plus the typed confirmation
`REINSTATE PLATFORM ADMIN`.

Set `reset_mfa` to `true` to reset the second factor. Run once with
`dry_run: true` first: it does the same checks and prints what would change
without writing anything. On the real run the script deletes the TOTP row and
recovery codes, revokes every session and writes `mfa.reset.break_glass` (and
`platform.admin_recovered`) to the audit log in one transaction. The person
signs in with their password and enrols a fresh authenticator at `/mfa/enrol`.
The workflow never creates an account, never resets a password and never
prints the email, reason, database URL or any secret.

### Rotating `AUTH_SECRET` invalidates every MFA enrolment

TOTP seeds are sealed with AES-256-GCM under a key derived from `AUTH_SECRET`.
Rotating `AUTH_SECRET` therefore makes every sealed seed unreadable at once:
**all admins, reviewers and moderators lose their enrolment, existing recovery
codes cannot be used, and pending enrolments must start over.** Sessions are
also invalidated by the rotation.

Re-enrolment procedure:

1. Announce a maintenance window and expect every admin to re-enrol before
   their next admin action; admin surfaces fail closed and redirect to
   `/mfa/enrol` until a new factor is confirmed.
2. Rotate `AUTH_SECRET` through the normal production secret process, update
   the environment variable(s) on Vercel and redeploy. Do not reuse the old
   value.
3. Every admin signs in with their password (sessions were revoked) and
   enrols a fresh authenticator at `/mfa/enrol`; ten new recovery codes are
   shown once and must be saved.
4. Any admin who cannot enrol (lost device and recovery codes) goes through
   `admin-recovery.yml` with `reset_mfa: true` in that environment, after
   approval, to clear the stale rows; they then enrol normally.
5. Verify with `mfa.enrolled` / `mfa.verified` audit entries and confirm no
   admin can open an admin surface while unenrolled.

Never set `E2E_MFA_SECRET` in production; it exists only for end-to-end
fixtures.

## E2E fixtures

`prisma/seed-e2e.ts` enrols the admin, desk, reviewer and platform fixtures
with `E2E_MFA_SECRET` (default `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP`).
`e2e/helpers.ts` completes the real TOTP form on login and refreshes step-up
when a cached admin session is reused. Production never sets this secret.

## Audit actions

`mfa.enrolled`, `mfa.verified`, `mfa.verify_failed`, `mfa.enrolment_restarted`,
`mfa.reset.break_glass`, `platform.admin_recovered`.
