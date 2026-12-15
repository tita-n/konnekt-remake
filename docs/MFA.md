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

If an admin loses both their device and recovery codes, the **existing guarded
`admin-recovery.yml` workflow** resets them. It is the only reset path: it runs
against staging, requires the approval issue (`DEPLOY_APPROVERS`, one-time
code, 30-minute window, approve comment) and the typed confirmation.

Set the `reset_mfa` input to `true`. The script deletes the TOTP row and
recovery codes, revokes every session and writes `mfa.reset.break_glass` (and
`platform.admin_recovered`) to the audit log. The person signs in with their
password and enrols a fresh authenticator. The workflow never creates an
account and never resets a password.

Recovery is staging-only in this repository; a production lock-out follows the
production change process (documented separately) rather than an unguarded
script.

## E2E fixtures

`prisma/seed-e2e.ts` enrols the admin, desk, reviewer and platform fixtures
with `E2E_MFA_SECRET` (default `JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP`).
`e2e/helpers.ts` completes the real TOTP form on login and refreshes step-up
when a cached admin session is reused. Production never sets this secret.

## Audit actions

`mfa.enrolled`, `mfa.verified`, `mfa.verify_failed`, `mfa.enrolment_restarted`,
`mfa.reset.break_glass`, `platform.admin_recovered`.
