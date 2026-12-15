# Consolidated security review

One page for a reviewer who has not read the phase reports. It states what is
enforced, where it is enforced, and what remains. The per-phase reviews
(`docs/PHASE-3-ATTACK-SURFACE.md`, `PHASE-4-ATTACK-SURFACE.md`,
`PHASE-5-ATTACK-SURFACE.md`, `docs/HARDENING.md`, `docs/INVARIANTS.md`) hold the
detail; this file does not replace them.

Run `npm run readiness` for the current state of the deployment controls, the
environment profile, the restore drill and the static wiring checks.

## Identity and sessions

- Custom auth: Argon2id password hashes, random session tokens stored hashed,
  httpOnly/Secure/SameSite=Lax cookies, CSRF double-submit bound to the session
  token via HMAC. Sign-in rotates the session; suspension, role removal and a
  campus switch-off revoke sessions immediately.
- Every server action and route handler re-checks authorisation and tenant
  scope. The UI is never the authority.
- Signup is gated by Turnstile, email codes and student verification; the cap
  counts VERIFIED + PENDING and fails closed when reached.
- No MFA for students. Platform admins have no second factor beyond GitHub
  account security; treat the GitHub account as the root credential.

## Tenancy

- `tenantDb(universityId)` injects the tenant into every read, write and delete
  and removes platform models from its surface. ESLint blocks the unscoped
  client outside platform-admin code and infrastructure.
- Postgres partial unique indexes and a trigger back the invariants that
  application code could otherwise forget: one verified student per matric per
  campus, one pending request per user, one approved request per matric,
  case-insensitive email uniqueness, one role per user/campus, and append-only
  audit rows.
- Support cases are deliberately platform-scoped, with the campus filter
  enforced in the action, because a logged-out person has no tenant.

## Authorisation surfaces

- Roles: STUDENT, REVIEWER, MODERATOR, OFFICIAL, UNIVERSITY_ADMIN,
  PLATFORM_ADMIN. `docs/AUTHORITY-MATRIX.md` is generated from
  `scripts/authority-matrix.mjs` and checked in CI (`npm run check:authority`).
- Messaging and official accounts have their own authorisation notes in
  `docs/MESSAGING-AUTHORIZATION.md`; conversation reads are membership-scoped,
  not role-scoped.
- Kill switches and read-only mode are server-side (`src/lib/domain/brakes.ts`)
  and audited. Read-only still permits auth, export, deletion, appeals and
  support.

## Browser and network

- Strict CSP with a per-request nonce and `strict-dynamic`; no inline event
  handlers. Ably and Sentry hosts are listed exactly, never wildcarded.
- HSTS with `includeSubDomains; preload` in production; `frame-ancestors
  'none'`; `www` redirects to the apex.
- Turnstile on public forms; rate limits in Upstash per policy
  (`src/lib/security/rate-limit.ts`), including the two cron endpoints (30 calls
  per 10 minutes per address).
- Uploads are re-encoded with `sharp`, which strips EXIF and rejects
  non-images. ID images use `authenticated` Cloudinary delivery and a 120-second
  signed URL only after an authorisation check.

## Data and privacy

- Audit metadata holds ids, actions, counts and old/new states only. No names,
  emails, matric numbers or image references.
- ID images are deleted when a verification is decided, in the same transaction
  that nulls the reference.
- `docs/RETENTION.md` lists what is kept and which rows are not yet swept. Those
  gaps are known, not claimed as done.
- Sentry scrubbing removes cookies, tokens, emails, matric numbers and query
  strings; the server SDK is initialised outside middleware and stays inert
  without a DSN. Client SDK is lazy-loaded.
- Log redaction covers secrets and personal data; `docs/OBSERVABILITY.md`
  records the rules.

## Operations

- Production is a separate Vercel project with its own Neon project, Upstash,
  Cloudinary keys, Turnstile widget, Ably app, VAPID pair, Resend domain, Sentry
  project and backup bucket. Staging is untouched.
- Deploys are manual: a `v*` tag or a full SHA already green on `main`, a typed
  confirmation, a recent backup, an approval issue approved by an account in
  `DEPLOY_APPROVERS` (and a GitHub required reviewer where the plan offers one),
  then migrate, deploy and smoke.
- The gate and the recovery workflows use only the built-in token, with
  `issues: write` on the gate job. No third-party action sits in the deploy path.
- Backups are age-encrypted, 7 daily and 4 weekly, with the private key offline.
  The restore drill is manual, reviewed and reports PASS/FAIL with counts only.
- The weekly metrics job is read-only and produces aggregated counts.

## CI controls

- Types, lint, unit and integration suites, E2E and accessibility, Lighthouse,
  production security invariants, performance budgets, a production dependency
  audit, a secret scan, the UI-only presentation guard, the test floor and a
  skipped-test guard.
- `npm run check:invariants`, `npm run test:security`,
  `npm run check:authority`, `npm run check:no-mock-db`,
  `npm run lint:migrations` are part of the same run.
- Dependabot PRs are not auto-merged; major framework bumps wait for a human.

## Residual risks and open items

| Risk | State | Mitigation / next |
| --- | --- | --- |
| No independent penetration test or code audit | Open | Budget one before a second university. |
| No MFA for platform admins | Accepted for the pilot | Strong unique password, hardware key on the GitHub account, `DEPLOY_APPROVERS` limited to two people. |
| Shared Cloudinary account with a production key prefix | Accepted for the pilot | Move to a second account before paid media volume or a second campus. |
| Dependabot updates unmerged (including major versions) | Open | Review and merge selectively; do not merge major bumps blind. |
| Expired sessions, consumed email codes and signup drafts are not swept on a schedule | Documented gap | Add a bounded purge to the daily scheduler before scale. |
| Support case retention is not automated | Documented gap | Agree a review period, then add the purge. |
| Legal drafts await lawyer sign-off | Open, blocking | `docs/LEGAL-REVIEW.md`. |
| No uptime monitor or on-call rotation exists yet | Manual setup | External monitor on `/api/health/public` with alerting to a monitored inbox. |
| Error budget and alert thresholds are documented, not paged | Accepted for the pilot | Add alerting once Sentry and the monitor are live. |

## How to verify a claim here

```bash
npm run check:invariants
npm run test:security
npm run check:authority
npm run lint:migrations
npm run check:env -- production   # names and shapes only, never values
npm run readiness
```

Each command exits non-zero on failure and prints names, never secret values.

## Admin MFA (pre-pilot polish)

All four admin roles (platform admin, university admin, reviewer, moderator)
must confirm a TOTP second factor before any admin page or action runs; the
guard is in `requirePlatformAdmin` / `requireUniversityRole`, so a new admin
route inherits it. Step-up re-verification (10 minutes) gates suspension, role
changes, kill switches and ID photo access; the ID photo route returns 403
rather than redirecting. Recovery codes are hashed and single-use; the TOTP
seed is sealed with AUTH_SECRET. The break-glass reset is only reachable
through the existing approval-gated `admin-recovery.yml`. See `docs/MFA.md`.
