# Production environment

Production is a **separate set of resources** from staging. Today the single
Vercel project's Production environment is staging; nothing in this document
changes that project. Follow the order below and keep staging untouched.

The app lives at **https://<your-domain>** (apex). That domain is configured
once, as `APP_URL`; no file in the repository names it. Point `www` at the apex
with a redirect at the registrar or CDN edge (Vercel cannot derive the host
from `APP_URL`), and Vercel terminates TLS. Readiness, the smoke test,
security.txt and the PWA manifest all derive the host from `APP_URL`; set
`PRODUCTION_DOMAIN` only if the canonical host must differ from it.

The production deploy is manual only, through
`.github/workflows/deploy-production.yml`. It needs a human approval before any
step runs: GitHub's environment **required reviewer** where the plan provides
it, and the workflow's own **approval issue** on every plan. See §4.

## 1. Resources to create

| Resource | What to create | Why separate |
| --- | --- | --- |
| Vercel | A new project connected to this repository. Do **not** enable automatic Git deployments. Production and Preview variables are set on this project only. | A deploy or rollback in one environment can never move the other. |
| Neon | A **separate production project** with its own database. Copy the **pooled** connection string and the **unpooled** connection string. Region: same continent as the functions (EU, `fra1`). | Neon documents a project as "fully isolated, with separate data and credentials", with project-level settings such as the restore history window and IP Allow rules applying to every branch in it ([object model](https://neon.com/docs/concepts/the-object-model), [projects](https://neon.com/docs/manage/projects)). A separate project is recommended over a branch of the staging project: a staging mistake cannot consume production's restore history, share its credentials or be restored over it. |
| Upstash Redis | A new Redis database in the same region as the Vercel functions (`eu-west-1` / Frankfurt). Copy the REST URL and token. | Staging can exhaust rate-limit quota without touching production. |
| Cloudinary | A new API key set. Put every production upload under the folder prefix `konnekt-prod/` (staging stays `konnekt/`). | Quota and deletion blast radius. See the trade-off below. |
| Cloudflare Turnstile | A new widget whose hostname is `<your-domain>` and `www.<your-domain>`. Copy the site key and secret key. | A leaked or bypassed staging widget cannot protect production. |
| Ably | A new app and a server key with **publish** and **token** capabilities. | Monthly message and MAU quotas are per app. |
| Web Push | **New VAPID keys for production**, generated with `npm run vapid:keys` and stored only as secrets. Staging keeps its own pair. | Each environment needs its own VAPID pair; staging and production must differ. Reusing one pair lets a staging subscription receive production push and makes key rotation a two-environment outage. Rotating keys invalidates existing subscriptions. |
| Resend | A verified sending domain `<your-domain>` (see §3). A new API key restricted to sending. | Sender reputation and bounce handling stay separate. |
| Sentry | A new project (platform: Next.js) in the same region as the data. Copy the DSN, note the exact ingest host. | Error volume and data retention are per project. |
| Object storage | A private S3-compatible bucket for encrypted logical backups (Cloudflare R2 or Backblaze B2). | Independent of Neon. Created in the backups step; the deploy workflow refuses without a recent successful backup. |
| Uptime monitor | A free external monitor on `/api/health/public` (see `docs/STAGING.md` / backups step). | Independent of Vercel and Neon. |

### Cloudinary isolation trade-off

One Cloudinary account with a production key set and the `konnekt-prod/`
prefix gives separate credentials and folders but shares the account's storage
and transformation quota. A **second Cloudinary account** isolates quota,
billing and a leaked credential completely, at the cost of another dashboard,
another key rotation and another thing to monitor. For a 300–500 student pilot
the key+prefix option is sufficient; move to a second account before a second
university or before any paid media volume.

## 2. Environment variables

Every value below is a **Sensitive** Vercel variable on the production project
and a secret in the GitHub `production` environment, prefixed `PRODUCTION_`.
Values are never printed by any script. Generate `AUTH_SECRET`,
`NOTIFICATION_DISPATCH_SECRET` and the VAPID keys with the commands shown.

| Variable | Where it comes from | GitHub secret | Vercel variable |
| --- | --- | --- | --- |
| `APP_URL` | `https://<your-domain>` (no trailing slash) | `PRODUCTION_APP_URL` | `APP_URL` |
| `DATABASE_URL` | Neon production project → **pooled** connection string | `PRODUCTION_DATABASE_URL` | `DATABASE_URL` |
| `DIRECT_URL` | Neon production project → **unpooled** connection string | `PRODUCTION_DIRECT_URL` | not needed at runtime |
| `AUTH_SECRET` | `openssl rand -base64 48` | `PRODUCTION_AUTH_SECRET` | `AUTH_SECRET` |
| `SESSION_TTL_DAYS` | `30` | optional | `SESSION_TTL_DAYS` |
| `RATE_LIMIT_MULTIPLIER` | `1` | optional | `RATE_LIMIT_MULTIPLIER` |
| `RESEND_API_KEY` | Resend → API Keys (sending only) | `PRODUCTION_RESEND_API_KEY` | `RESEND_API_KEY` |
| `EMAIL_FROM` | `Konnekt <hello@<your-domain>>` | `PRODUCTION_EMAIL_FROM` | `EMAIL_FROM` |
| `EMAIL_REDIRECT_TO` | **must be unset in production** | — | — |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary → Dashboard | `PRODUCTION_CLOUDINARY_CLOUD_NAME` | `CLOUDINARY_CLOUD_NAME` |
| `CLOUDINARY_API_KEY` | Cloudinary → API Keys | `PRODUCTION_CLOUDINARY_API_KEY` | `CLOUDINARY_API_KEY` |
| `CLOUDINARY_API_SECRET` | Cloudinary → API Keys | `PRODUCTION_CLOUDINARY_API_SECRET` | `CLOUDINARY_API_SECRET` |
| `UPSTASH_REDIS_REST_URL` | Upstash → database → REST API | `PRODUCTION_UPSTASH_REDIS_REST_URL` | `UPSTASH_REDIS_REST_URL` |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash → database → REST API | `PRODUCTION_UPSTASH_REDIS_REST_TOKEN` | `UPSTASH_REDIS_REST_TOKEN` |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile widget | `PRODUCTION_NEXT_PUBLIC_TURNSTILE_SITE_KEY` | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile widget | `PRODUCTION_TURNSTILE_SECRET_KEY` | `TURNSTILE_SECRET_KEY` |
| `TURNSTILE_BYPASS` | `0` | — | `TURNSTILE_BYPASS` |
| `REALTIME_MODE` | `ably` (or `polling` deliberately) | `PRODUCTION_REALTIME_MODE` | `REALTIME_MODE` |
| `ABLY_API_KEY` | Ably app → API Keys (`name:secret`) | `PRODUCTION_ABLY_API_KEY` | `ABLY_API_KEY` |
| `VAPID_PUBLIC_KEY` | `npm run vapid:keys` in the production environment only; never the staging pair | `PRODUCTION_VAPID_PUBLIC_KEY` | `VAPID_PUBLIC_KEY` |
| `VAPID_PRIVATE_KEY` | the same `npm run vapid:keys` run as the public key | `PRODUCTION_VAPID_PRIVATE_KEY` | `VAPID_PRIVATE_KEY` |
| `VAPID_SUBJECT` | `mailto:hello@<your-domain>` | `PRODUCTION_VAPID_SUBJECT` | `VAPID_SUBJECT` |
| `NOTIFICATION_DISPATCH_SECRET` | `openssl rand -base64 48` | `PRODUCTION_NOTIFICATION_DISPATCH_SECRET` | `NOTIFICATION_DISPATCH_SECRET` |
| `ANNOUNCEMENT_CRON_SECRET` | `openssl rand -base64 48` | `PRODUCTION_ANNOUNCEMENT_CRON_SECRET` | `ANNOUNCEMENT_CRON_SECRET` |
| `SENTRY_DSN` | Sentry → project → Client Keys (server) | `PRODUCTION_SENTRY_DSN` | `SENTRY_DSN` |
| `NEXT_PUBLIC_SENTRY_DSN` | Sentry → project → Client Keys (browser) | `PRODUCTION_NEXT_PUBLIC_SENTRY_DSN` | `NEXT_PUBLIC_SENTRY_DSN` |
| `SENTRY_ENVIRONMENT` | `production` | — | `SENTRY_ENVIRONMENT` |
| `SENTRY_INGEST_HOST` | DSN host only, e.g. `o123.ingest.sentry.io`; no scheme, path or wildcard | `PRODUCTION_SENTRY_INGEST_HOST` | `SENTRY_INGEST_HOST` |
| `SENTRY_AUTH_TOKEN` | Sentry → Settings → Auth Tokens (source-map upload only) | `PRODUCTION_SENTRY_AUTH_TOKEN` | `SENTRY_AUTH_TOKEN` (build) |
| `SENTRY_ORG` / `SENTRY_PROJECT` | Sentry organisation slug / project slug | optional | build |
| `SECURITY_CONTACT_EMAIL` | The address you want published in `security.txt` | `PRODUCTION_SECURITY_CONTACT_EMAIL` | `SECURITY_CONTACT_EMAIL` |
| `VERCEL_TOKEN` | Vercel → Account → Tokens, scoped to the production project | `PRODUCTION_VERCEL_TOKEN` | — |
| `VERCEL_ORG_ID` | Vercel project → Settings → General | `PRODUCTION_VERCEL_ORG_ID` | — |
| `VERCEL_PROJECT_ID` | Vercel project → Settings → General | `PRODUCTION_VERCEL_PROJECT_ID` | — |
| `SMOKE_TEST_EMAIL` / `SMOKE_TEST_PASSWORD` | A production test student you create through bootstrap | `PRODUCTION_SMOKE_TEST_*` | — |
| `SMOKE_PUBLIC_POST_PATH` / `SMOKE_PRIVATE_MARKER` | An opted-in public post path and a marker string that must not leak | `PRODUCTION_SMOKE_*` | — |
| `SMOKE_EMAIL_DOMAIN` / `SMOKE_DKIM_SELECTOR` | `<your-domain>` / `resend` | `PRODUCTION_EMAIL_DOMAIN`, `PRODUCTION_DKIM_SELECTOR` | — |
| `BACKUP_*` | Backup bucket credentials; see `docs/BACKUPS.md` | `PRODUCTION_BACKUP_*` | — |

`npm run check:env -- production` validates every name and shape above without
printing values, requires `APP_URL` to be the production host, and fails on a
staging variable such as `EMAIL_REDIRECT_TO`, `TURNSTILE_BYPASS=1` or
`SEED_PLATFORM_ADMIN_EMAIL`.

## 3. DNS records

Add these at the registrar/DNS host for `<your-domain>`. Leave Cloudflare's
proxy off for the Resend records.

### Vercel

| Type | Name | Value | Notes |
| --- | --- | --- | --- |
| `A` | `@` | `76.76.21.21` | Vercel's documented apex target; confirm the value Vercel shows when you add the domain. |
| `CNAME` | `www` | `cname.vercel-dns.com` | Vercel redirects `www` to the apex (also enforced in `vercel.json`). |
| `CAA` | `@` | `0 issue "letsencrypt.org"` (or the Vercel-provided CAA) | Only if you already publish CAA records. |

HTTP is redirected to HTTPS by Vercel; the app also sends HSTS with
`includeSubDomains; preload` in production.

### Resend (transactional email)

Resend shows the exact values for your domain; the names and types are fixed:

| Type | Name | Value |
| --- | --- | --- |
| `TXT` | `resend._domainkey` | `p=<key copied from Resend>` — do not truncate |
| `MX` | `send` | `feedback-smtp.<region>.amazonses.com`, priority `10` (the region you chose when adding the domain) |
| `TXT` | `send` | `v=spf1 include:amazonses.com ~all` |
| `TXT` | `_dmarc` | `v=DMARC1; p=quarantine; rua=mailto:dmarc@<your-domain>; adkim=s; aspf=s; pct=100` |

Start DMARC at `p=none` for the first week if you prefer to observe, then move
to `p=quarantine`. Do not put the Resend SPF record on the apex; it belongs on
the `send` return-path subdomain so it cannot conflict with any future apex mail.

### Security contact

`/.well-known/security.txt` is generated by `src/app/api/security-txt/route.ts`
and rewritten from that path in `next.config.ts`. Its `Contact`, `Canonical`
and `Policy` lines follow `APP_URL` and `SECURITY_CONTACT_EMAIL`, and
`Expires:` is set one year ahead of the build time, so every deploy renews it
and it cannot go stale. No manual edit is needed.

## 4. GitHub environment and approval controls

Create a GitHub Environment named `production`:

1. **Settings → Environments → New environment → `production`.**
2. **Required reviewers** (optional, paid plans): add your account and a second
   person if available. When the plan does not offer it, the in-workflow gate
   below is the approval; nothing else changes.
3. **Deployment branches and tags**: allow `main` and tags matching `v*` only.
4. Add every `PRODUCTION_*` secret in §2. Nothing is stored in the repository.
5. **Settings → Secrets and variables → Actions → Variables → New repository
   variable `DEPLOY_APPROVERS`**: a comma separated list of GitHub logins that
   may approve production deploys and platform recovery runs, for example
   `tita-n,second-reviewer`. This is not a secret; the gate fails closed when it
   is missing or empty.

### The approval gate

GitHub's required reviewers are a paid feature for private repositories, so the
workflow carries its own gate that works on every plan:

1. The run verifies the typed confirmation and resolves the release ref to a
   commit that is already on `main` with a green CI run.
2. It opens an issue titled `[deploy approval] production <version> <code>`
   containing the environment, the version, the full commit, the requester and
   a one-time code.
3. It waits up to **30 minutes** for a comment on that issue that contains the
   code, authored by an account in `DEPLOY_APPROVERS`.
4. On approval it appends a deploy-log entry to the issue — requester, commit,
   version, approver and approval time — and the deploy continues.
5. Without an approve comment the run fails and nothing is migrated, deployed
   or restored. Re-run the workflow for a new code; codes are single-run only.

`DEPLOY_APPROVERS` is the only gate input. There is no bypass input and the
token is the built-in `GITHUB_TOKEN` with `issues: write` on the gate job only;
the deploy, migrate and smoke jobs keep `contents: read` and `actions: read`.
No third-party action is used.

The production readiness check (`npm run readiness`) reports which controls are
active; it can also be printed on its own with:

```bash
DEPLOY_APPROVERS="tita-n" GITHUB_TOKEN="<token>" GITHUB_REPOSITORY="tita-n/konnekt-remake" \
  node scripts/deploy-approval.mjs status
```

Reading the environment's protection rules needs repository administration; when
the token cannot read them the report says `unknown` rather than guessing.

The same gate runs in front of `restore-drill.yml` (against the `restore-drill`
environment) and `admin-recovery.yml` (against either the `staging` or the
`production` GitHub environment, whichever the run selects). Those workflows
keep their own required reviewers if the plan provides them; the issue gate is
in addition, never instead of, the typed confirmation inside each workflow.

### Admin recovery and MFA reset (production and staging)

`Actions → Admin recovery → Run workflow` is the only supported way to
reinstate a locked-out platform administrator or reset their second factor in
production. It uses the same approval gate as deploys and the same typed
confirmation (`REINSTATE PLATFORM ADMIN`):

1. Choose `environment: production` (or `staging`), the admin's exact email, a
   reason (stored in the audit log) and the confirmation. Leave `reset_mfa`
   off unless the admin has also lost their device and recovery codes.
2. **Run with `dry_run: true` first.** It performs the same environment and
   account checks, writes nothing, creates no audit row, and prints only a
   summary of what would change.
3. Approve the recovery issue: an allowlisted `DEPLOY_APPROVERS` account
   comments the one-time code within 30 minutes. Nothing runs before that.
4. Re-run with `dry_run: false` (and `reset_mfa: true` if needed). The job uses
   the selected GitHub environment's `DIRECT_URL` secret, never prints the
   email, reason, database URL or any secret, and writes
   `platform.admin_recovered` — plus `mfa.reset.break_glass` when MFA was
   reset and a factor actually existed — to the audit log in one transaction.
   Sessions are revoked so the admin signs in again with their password.

The recovery job only receives the selected environment's secrets, only runs
for `staging` or `production`, never creates an account and never resets a
password. **Rotating `AUTH_SECRET` invalidates every MFA enrolment** because
the TOTP seeds are sealed under a key derived from it; follow the re-enrolment
procedure in `docs/MFA.md` when rotating it.

The deploy log is the approval issue: filter issues by `deploy approval` and read
the `<!-- deploy-log -->` comment. GitHub's own environment deployment history
records the run, actor and commit as well.

The deploy workflow still refuses a ref that is not a `v*` tag or a full commit
SHA already on `main` with a green CI run, refuses without the typed
confirmation, and refuses without a successful backup run younger than 26 hours.

## 5. First production bootstrap

Run **Actions → Bootstrap production → Run workflow** in the `production`
environment with:

- `confirm` = `bootstrap production`
- `university_json` — for example:

```json
{
  "name": "University of Lagos",
  "shortName": "UNILAG",
  "slug": "unilag",
  "accentColor": "#147A57",
  "timezone": "Africa/Lagos",
  "studentEmailDomains": ["student.unilag.edu.ng", "unilag.edu.ng"],
  "matricPattern": "^\\d{2}/\\d{4,5}/\\d{3}$",
  "labels": { "college": "College", "faculty": "Faculty", "department": "Department" },
  "idCardEnabled": true,
  "vouchingEnabled": true,
  "status": "ACTIVE"
}
```

- `academic_csv` — one row per node, header optional:

```csv
type,name,parent,levels
COLLEGE,College of Engineering,,
FACULTY,Faculty of Engineering,College of Engineering,
DEPARTMENT,Software Engineering,Faculty of Engineering,100|200|300|400|500
```

- `university_admin_email` and `platform_admin_email`.

The run is idempotent (matched by university slug, academic path and email),
writes one `production.bootstrap` audit row, and emails a single-use password
link. It never creates demo accounts, never prints a password, and refuses to
run unless `DEPLOY_ENVIRONMENT=production`, `NODE_ENV=production` and the
workflow is in the `production` environment.

After bootstrap, create the smoke-test student through the normal signup flow
and store its credentials as `PRODUCTION_SMOKE_TEST_EMAIL` /
`PRODUCTION_SMOKE_TEST_PASSWORD`.

## 6. Deploying

1. Merge to `main`, wait for CI to succeed.
2. Create a tag: `git tag v0.1.0 && git push origin v0.1.0`.
3. Actions → **Deploy production** → Run workflow with `release_ref=v0.1.0`
   and `confirm=deploy production`.
4. Approve the run: if the `production` environment has required reviewers,
   approve the review; then open the approval issue the run creates, read the
   one-time code and comment it from an account in `DEPLOY_APPROVERS`.
5. The workflow validates env, checks the Vercel variable names, requires a
   recent backup, migrates with `DIRECT_URL`, deploys the production project,
   and runs `npm run smoke:production -- https://<your-domain>`.

Nothing deploys to production automatically, and the staging workflow in
`.github/workflows/deploy.yml` is unchanged.

## 7. Scheduler

An external cron job must call **both** endpoints; one call does not cover the
other. Details and the reason are in `docs/SCHEDULER.md`.

| Job | Method and URL | Header |
| --- | --- | --- |
| Notifications, reminders, audience push, notification purge | `POST https://<your-domain>/api/cron/notifications` | `Authorization: Bearer <NOTIFICATION_DISPATCH_SECRET>` |
| Publishing scheduled announcements | `POST https://<your-domain>/api/cron/announcements` | `Authorization: Bearer <ANNOUNCEMENT_CRON_SECRET>` |

Run both every 5 minutes (UTC) and send `Cache-Control: no-store`. Each endpoint
is limited to 30 calls per 10 minutes per address. Announcements are also
published lazily on read, so a missed announcement call delays the push, not the
notice.
