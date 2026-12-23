# Staging deployment

This is the one-time setup from empty accounts to a smoke-tested staging deployment. Nothing here asks you to paste a secret into chat or commit one. Run `npm run check:env -- staging` locally with the values in your shell before using GitHub.

## 1. Accounts to create

| Service | Plan | What to create | Values you get |
| --- | --- | --- | --- |
| **Neon** | Free/starter | Staging: one project with `staging` and `e2e` branches. Production: a **separate project** (recommended). Neon documents a project as fully isolated with its own data, credentials and project-level settings such as the restore history window and IP Allow rules ([object model](https://neon.com/docs/concepts/the-object-model), [projects](https://neon.com/docs/manage/projects)); a branch of the staging project would share those settings and could be restored over staging. | Pooled `DATABASE_URL`, unpooled `DIRECT_URL` for each branch |
| **Vercel** | Hobby/pro | One project linked to `tita-n/konnekt-remake`. Add the staging domain. | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` |
| **Resend** | Free/pro | Add and verify the sending domain (e.g. `<your-domain>`). Create one API key. | `RESEND_API_KEY`, `EMAIL_FROM` |
| **Cloudinary** | Free/pro | One cloud. Note the cloud name, API key and secret. | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` |
| **Upstash Redis** | Free | One Redis database in the same region as Vercel. | `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` |
| **Cloudflare Turnstile** | Free | One widget for the staging hostname; add `localhost` for local dev. | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` |
| **Sentry** | Free | One Next.js project. Copy the DSN. | `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_DSN` |

Use separate values for staging and production. Do not reuse the production Neon branch, Vercel project environment or Turnstile secret for e2e.

## 2. Environment variables

Every deployed server (staging and production) requires all of these. `NEXT_PUBLIC_*` values are public by design; everything else is server-only.

| Variable | Where to find it | Staging example |
| --- | --- | --- |
| `NODE_ENV` | Set by Vercel | `production` |
| `APP_URL` | Your staging URL, no trailing slash | `https://staging.<your-domain>` |
| `DATABASE_URL` | Neon → **same staging branch** → pooled connection string | `postgresql://.../konnekt?sslmode=require` |
| `DIRECT_URL` | Neon → branch → unpooled connection string | `postgresql://.../konnekt?sslmode=require` |
| `AUTH_SECRET` | `openssl rand -base64 48` | 32+ random characters |
| `SESSION_TTL_DAYS` | Choose 1–90 | `30` |
| `RATE_LIMIT_MULTIPLIER` | Optional content-limit multiplier, 1–10. Leave unset in production. | `3` on a beta staging only |
| `RESEND_API_KEY` | Resend → API Keys | `re_...` |
| `EMAIL_FROM` | Verified sender | `Konnekt <no-reply@localhost>` |
| `EMAIL_REDIRECT_TO` | Optional staging safety net, comma separated | your inbox |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary dashboard | `konnekt-staging` |
| `CLOUDINARY_API_KEY` | Cloudinary dashboard | numeric key |
| `CLOUDINARY_API_SECRET` | Cloudinary dashboard | secret |
| `UPSTASH_REDIS_REST_URL` | Upstash → REST API | `https://...upstash.io` |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash → REST API | token |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Turnstile widget | site key |
| `TURNSTILE_SECRET_KEY` | Turnstile widget | secret key |
| `TURNSTILE_BYPASS` | Must be `0` | `0` |
| `NEXT_PUBLIC_SENTRY_DSN` | Sentry project settings | optional but recommended |
| `SENTRY_DSN` | Sentry project settings | optional but recommended |
| `SENTRY_ENVIRONMENT` | Choose a label | `staging` |
| `SEED_PLATFORM_ADMIN_EMAIL` | First platform admin for the guarded bootstrap workflow | a real inbox you control |

Each environment needs its **own VAPID pair** for web push: generate separate
keys for staging and production with `npm run vapid:keys` and never copy the
staging pair into production (or the reverse). A shared pair lets one
environment's subscriptions receive the other's push and turns a key rotation
into an outage in both. See `docs/PRODUCTION.md` §1.

Never run `db:seed` against staging: it creates demo accounts and a known password. `SEED_PLATFORM_ADMIN_EMAIL` is used only by the guarded Staging bootstrap workflow, which creates one admin with no usable password and emails a reset link.

## 3. Database setup

1. In Neon, create the staging branch and copy its pooled and unpooled URLs.
2. Locally, run the migration directly against the unpooled URL:

   ```bash
   DATABASE_URL="<staging unpooled URL>" npx prisma migrate deploy
   ```

3. Do **not** run `npm run db:seed`; the seed guard refuses production but there is no reason to put demo accounts in staging.
4. Create a test account through the real signup flow for the smoke login, or leave `SMOKE_TEST_EMAIL` empty and the smoke test will skip only the login section.

The e2e database is separate. For a Neon e2e branch, set `E2E_DATABASE_URL` to a branch/database ending in `_e2e`, set `E2E_ALLOW_REMOTE=1`, and run `npm run e2e:db:prepare`.

## 4. Vercel project settings

- Framework preset: **Next.js**.
- Root directory: repository root.
- Node.js: **22.x**.
- Build command: `npm run build`.
- Install command: `npm ci`.
- Production branch: `main`.
- **This repository's `konnekt-remake` project is the staging project.** Its
  Vercel **Production** environment is staging, and `konnekt-remake.vercel.app`
  is that environment. Do not add real production tenants or production secrets
  to this project.
- Put every variable above in the Vercel **Production** environment only. The
  Deploy workflow is staging-only and no longer deploys Preview.
- Automatic Vercel **Git deployments are disabled** by
  `"git": { "deploymentEnabled": false }` in `vercel.json`. Do not re-enable
  them in the dashboard: the GitHub **Deploy** workflow is the only deploy path.
- Set `APP_URL` to the staging origin with **no trailing slash and no quotes**.
- Disable Vercel Authentication for the staging domain, or create an automation bypass secret and store it as `VERCEL_AUTOMATION_BYPASS_SECRET`.
- Do not enable Vercel's own Cron or build cache overrides that skip `prisma generate`.

## 5. GitHub secrets

Create a GitHub **Environment** named `staging` with these secrets. This repository has no production environment: every staging workflow is hard-guarded to `environment: staging`.

Required:

- `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`
- `APP_URL`, `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`
- `RESEND_API_KEY`, `EMAIL_FROM`, `EMAIL_REDIRECT_TO`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
- `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
- `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_BYPASS=0`
- `SEED_PLATFORM_ADMIN_EMAIL` — the first platform admin created by the bootstrap workflow.

Recommended:

- `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_DSN`

Scheduler (optional):

- `ANNOUNCEMENT_CRON_SECRET` — must also be set in the Vercel Production environment; the scheduler skips with a notice until both exist.

Smoke-only (optional):

- `SMOKE_TEST_EMAIL`, `SMOKE_TEST_PASSWORD` — a real staging student account.
- `SMOKE_PUBLIC_POST_PATH` — a public post path to check the blurred preview.
- `SMOKE_PRIVATE_MARKER` — a body/author string that must never appear in public HTML.
- `VERCEL_AUTOMATION_BYPASS_SECRET` — only if deployment protection is enabled.

Staging QA fixtures (only for the guarded QA fixture workflows):

- `STAGING_QA_PASSWORD` — at least 12 characters; shared password for the synthetic QA accounts.
- `STAGING_QA_TOTP_SECRET` — a base32 TOTP secret of at least 20 bytes; enrolled for the QA university admin.

Put both values only in the GitHub `staging` environment, never in Vercel, and
never paste them into chat or logs. The fixture workflow prints counts only.
The QA fixture accounts use synthetic `@qa.konnekt.test` addresses; creating
them sends no email, and any mail triggered while using the accounts is still
redirected by `EMAIL_REDIRECT_TO`.

The workflow first installs dev dependencies (the validator needs `tsx`), then runs `check:env`, checks every required Vercel variable **name**, applies migrations with `DIRECT_URL`, and deploys with `vercel deploy --prod` so Vercel builds remotely with its Sensitive Production variables injected. It never pulls values onto the runner. Then it runs the smoke test against the public `APP_URL`, not the protected deployment URL. `check:env` reports all missing or malformed variables in one pass and never prints a value. A failed step fails the deployment run.

## 6. Email deliverability (SPF and DKIM)

In Resend → Domains → your domain:

1. Add the DKIM TXT record Resend gives you.
2. Add the SPF record Resend gives you (`v=spf1 include:... ~all`) or merge its include into your existing SPF record. Never create a second SPF record on the same name.
3. Add the DMARC record if you do not have one: start with `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain`.
4. Wait for Resend to show **Verified**, then send a test email.
5. Set `EMAIL_FROM` to an address on the verified domain. For staging, set `EMAIL_REDIRECT_TO` so real student addresses never receive test mail.

## 7. Cloudinary

- Create the cloud and copy the three values.
- The API key must allow asset creation (`create`/upload). A restricted key
  returns HTTP 403 `missing permissions (actions=["create"])` even when the
  signature is valid; the verification reports that reason and fails.
- ID card uploads use **signed** uploads (`type: authenticated`) from the server. Do not create an unsigned upload preset; unsigned presets are intentionally not used.
- Keep the default "block public access to authenticated assets" behaviour. The app generates 120-second signed URLs only after a reviewer check.
- Post images use signed direct uploads with a server-issued signature, restricted public delivery and random IDs.
- Optionally create a `konnekt` folder; the code creates subfolders itself.

## 8. Turnstile

- Add the staging hostname to the widget.
- Keep the secret server-side.
- Production validation rejects `TURNSTILE_BYPASS=1`. Use the documented test keys only in CI/local.

## 9. Deploy and verify

1. Merge to `main` and wait for **CI** to pass. The **Deploy** workflow starts automatically from that successful run; it can also be dispatched manually with `environment=staging`.
2. The workflow checks out the exact CI commit and refuses to deploy if `main` has moved on. It validates env and the runtime/migration database agreement before touching Vercel, runs `prisma migrate deploy` against the unpooled Neon URL, deploys, then runs:

   ```bash
   npm run smoke:staging -- https://staging.example
   ```

3. The smoke test checks health (including `migrationReady`), headers, `/design` 404, PWA manifest/service worker, public-preview privacy and (when credentials are set) a real login with cookie flags.
4. If any stage fails, the workflow fails loudly; do not promote. Fix the reported step and rerun the workflow.
5. `APP_URL` with a trailing slash fails before any deployment with the exact reason; remove the slash in the GitHub staging secret and in Vercel.
6. Migration changes must follow expand-and-contract: additive DDL first, destructive DDL only in a later release and only with a reviewed `-- migration-safety: destructive-approved: <reason>` annotation. `npm run lint:migrations` runs in CI.

## 10. Announcement scheduler

Scheduled announcements need one recurring caller for
`/api/cron/announcements`. Set `ANNOUNCEMENT_CRON_SECRET` in the staging and
production environments (at least 32 random bytes, separate per environment),
and never put it in a public URL that is logged.

Use the external scheduler described in `docs/SCHEDULER.md` to send a `POST`
(or `GET`) every five minutes, for example:

```bash
curl -fsS -X POST https://staging.example/api/cron/announcements \
  -H "Authorization: Bearer $ANNOUNCEMENT_CRON_SECRET"
```

The endpoint accepts a Bearer token or `?secret=` for providers that cannot set
headers. It compares the secret in constant time, returns a generic 401 for a
missing or wrong secret, fails closed if the variable is unset in production,
is limited to 30 calls per 10 minutes per caller and sends `Cache-Control:
no-store`. A due notice is claimed conditionally, so overlapping cron runs and
lazy read-time publishing still publish it exactly once. If the scheduler is
down, reads still publish due notices on demand; the scheduler is not the only
correctness mechanism. Do not enable Vercel's own cron for this route unless it
sends the secret.

## 11. First staging tenant and platform admin

Run **Staging bootstrap** (`workflow_dispatch`, environment `staging`) once. It:

1. Refuses unless the selected environment is exactly `staging` and no
   production marker (`VERCEL_ENV`, `APP_ENV`, `KONNEKT_ENV`, `ENVIRONMENT`) is set.
2. Applies migrations with `DIRECT_URL`.
3. Creates Nova University and the full seed academic tree only when missing.
4. Creates the account in `SEED_PLATFORM_ADMIN_EMAIL` with a random,
   unguessable password hash and the `PLATFORM_ADMIN` role, then emails the
   normal `/reset-password?token=...` link through Resend (redirected by
   `EMAIL_REDIRECT_TO`). No password or token is printed or stored in plaintext.
5. Writes an append-only `staging.bootstrap` audit entry.

It is safe to rerun: entities are reused, the role is not duplicated, and no
email is sent again while a reset link is active or after one is used.

## 12. Announcement scheduler

The **Staging announcement scheduler** workflow is manual only
(`workflow_dispatch`). The five-minute caller is the external scheduler in
`docs/SCHEDULER.md`: it calls `POST ${APP_URL}/api/cron/announcements` with
`Authorization: Bearer $ANNOUNCEMENT_CRON_SECRET`, exactly as §10 requires. The
daily `staging-scheduler.yml` workflow is the fallback. Add the secret to both
GitHub staging and the Vercel Production environment before relying on it.

## 13. Staging verification

Run **Staging verification** manually with the staging URL. It has three jobs:

- Check every required Vercel variable **name** in Production (no values are
  requested).
- Run the Playwright smoke test, including cookie flags when `SMOKE_TEST_EMAIL`
  and `SMOKE_TEST_PASSWORD` exist.
- Run `scripts/staging-verify.mjs` against the real services: health, exact
  security-header snapshot, `/design` 404, PWA, public privacy, Turnstile
  missing/invalid token rejection, Resend acceptance, Cloudinary signed
  authenticated upload/read/expiry/deletion, Upstash limiting, applied
  migrations and the feed index, and signed Phase 3 attachment expiry.

It never prints a secret, signed URL, email address or token. Turnstile cannot
be completed by a bot; do one real-browser sign-up manually.

## 14. Staging QA fixtures

Two manual workflows create and remove the repeatable pre-pilot QA data. Both
are `workflow_dispatch` only, hard-guarded to `environment: staging`, refuse any
other environment or production marker, and use the same one-time-code human
approval gate as the elevated workflows (open the approval issue and comment
its code from an account in `DEPLOY_APPROVERS`; approve the GitHub environment
review too if one is configured). Neither workflow creates a platform admin.

### Setup

1. Run **Staging bootstrap** first so Nova University exists.
2. Add `STAGING_QA_PASSWORD` (12+ characters) and `STAGING_QA_TOTP_SECRET`
   (base32, 20+ bytes) to the GitHub `staging` environment. Generate the TOTP
   secret with `openssl rand -base64 32` converted to base32 with an
   authenticator-compatible encoder, or copy the standard base32 secret shown
   by your authenticator app's manual setup. Do not reuse production secrets.
3. Confirm `DIRECT_URL`, `AUTH_SECRET`, `APP_URL` and `EMAIL_REDIRECT_TO` exist
   in the `staging` environment and that `DEPLOY_APPROVERS` is set at repository
   level.

### Create fixtures

Run **Staging QA fixtures** with `environment=staging` and `confirm=fixtures`.
The workflow prepares migrations and idempotently creates:

- Students A-D: `QA- Student A` ... `QA- Student D`
  (`qa-student-a@qa.konnekt.test`, ..., `qa-student-d@qa.konnekt.test`).
- `QA- Reviewer`, `QA- Moderator` and `QA- College 1 Officer` at Nova; the
  officer is scoped to Nova's first root college.
- `QA- University Admin` at Nova with the sealed TOTP secret from
  `STAGING_QA_TOTP_SECRET` and the `UNIVERSITY_ADMIN` role.
- A second tenant, `QA- Lakeside University` (`qa-lakeside-university`), with
  its own College 1 / Faculty of Science / Computer Science tree.
- Four communities (`QA- Community 1` ... `QA- Community 4`) with the QA
  students as members.
- The `ICT Office` official account (`qa-ict-office`) with two published
  `QA-` announcements, one critical.
- Six `QA-` events, including one live now and one full event with a waitlist,
  plus community, official-account, sports and seminar events.
- Six `QA-` posts, including two community posts.

All QA users share `STAGING_QA_PASSWORD`; the password is hashed with argon2 and
never printed or stored in plaintext. Rerunning updates the same rows, keeps the
same memberships and RSVPs, and does not duplicate roles, content or audit rows
(it appends one `staging.qa_fixtures` audit entry per run).

### Clean up fixtures

Run **Staging QA cleanup** with `environment=staging` and `confirm=cleanup` after
the QA pass. It idempotently deletes fixture-created rows and `QA-` titled data:
posts, announcements, the ICT Office fixture account, events, communities, QA
users, QA-created academic nodes and the Lakeside fixture university. It prints
and audits counts only (`staging.qa_cleanup`); no email, password, token or URL
is printed. Audit logs are append-only, so a QA user that has become the actor
of an audit row is retained and reported as a count, along with a fixture
university that still has other users; this preserves the audit invariant. Run
it again to confirm zero deleted rows.

Both workflows never touch real staging tenants or data without the fixture
markers, and never print or commit secrets.

## What you must do by hand (minimum)

1. Create the Vercel, Neon, Resend, Cloudinary, Upstash, Turnstile and Sentry accounts.
2. Create the Neon production/staging/e2e branches and copy the six database URLs (pooled and unpooled for each branch).
3. Verify the Resend domain and publish its SPF/DKIM/DMARC DNS records.
4. Create the Vercel project, connect the repo, add the staging domain and set all environment variables in Vercel. Confirm automatic Git deployments are disabled by `vercel.json`.
5. Add the GitHub environment secrets listed above.
6. Create one real staging account for the smoke login (optional but recommended).
7. Merge a change to `main` and confirm CI triggers the Deploy workflow and the smoke job is green.

## 13. Locked-out platform administrator recovery

Recovery is a separate, manually approved workflow. It is intentionally not a
web route: no signed-in user can grant the platform role, and a locked-out
administrator cannot approve themselves.

**One-time GitHub setup:**

1. Repository **Settings → Environments → `staging` → Required reviewers** if
   the plan offers it. This is optional; the workflow gate below works without it.
2. Add at least one trusted reviewer and enable **Prevent self-review** if the
   repository plan supports it.
3. Keep the environment's deployment branches restricted to `main`.
4. Set the repository variable **`DEPLOY_APPROVERS`** to the comma separated
   GitHub logins allowed to approve elevated runs (this also gates production
   deploys and the restore drill). The workflow fails closed when it is empty.
5. Confirm the `staging` environment has `DIRECT_URL` (the unpooled staging
   Neon URL). Do not add production credentials to this environment.

**Recovery:**

1. Run **Admin recovery** (`workflow_dispatch`). Choose `environment=staging`,
   enter the existing administrator's exact email, a reason, and the literal
   confirmation `REINSTATE PLATFORM ADMIN`.
2. Approve the run: approve the environment review if one is configured, then
   open the approval issue the run creates and comment its one-time code from an
   account in `DEPLOY_APPROVERS`. The run waits up to 30 minutes.
3. The job refuses any non-staging environment or production marker, restores
   the `PLATFORM_ADMIN` role only if missing, restores a `SUSPENDED` account to
   `VERIFIED` and clears its suspension end date, revokes any live sessions
   when the role had to be recreated, and writes one
   `platform.admin_recovered` audit row.
4. It never creates an account, never resets a password, never prints the
   database URL or a password/token, and is safe to rerun. If the account was
   deleted, recovery fails and the administrator must use the normal signup
   path.

The workflow logs only whether recovery changed anything and whether the role
was already present. Every approval appends a deploy-log entry to the issue with
the requester, commit, approver and time; nothing in staging uses the production
approval gate, and the normal staging deploy still runs automatically after a
green CI run on `main`. The account must sign in again through `/login`; a
forgotten password uses the normal reset flow.

