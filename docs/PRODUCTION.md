# Production environment

Production is a **separate set of resources** from staging. Today the single
Vercel project's Production environment is staging; nothing in this document
changes that project. Follow the order below and keep staging untouched.

The app lives at **https://getkonnekt.com** (apex). `www` redirects to the apex
and Vercel terminates TLS. The production deploy is manual only, through
`.github/workflows/deploy-production.yml`, in the GitHub `production`
environment with a **required reviewer**.

## 1. Resources to create

| Resource | What to create | Why separate |
| --- | --- | --- |
| Vercel | A new project connected to this repository. Do **not** enable automatic Git deployments. Production and Preview variables are set on this project only. | A deploy or rollback in one environment can never move the other. |
| Neon | A new production project (or a dedicated root branch in a separate project) with its own database. Copy the **pooled** connection string and the **unpooled** connection string. Region: same continent as the functions (EU, `fra1`). | Separate storage, compute quota, branches and restore history. |
| Upstash Redis | A new Redis database in the same region as the Vercel functions (`eu-west-1` / Frankfurt). Copy the REST URL and token. | Staging can exhaust rate-limit quota without touching production. |
| Cloudinary | A new API key set. Put every production upload under the folder prefix `konnekt-prod/` (staging stays `konnekt/`). | Quota and deletion blast radius. See the trade-off below. |
| Cloudflare Turnstile | A new widget whose hostname is `getkonnekt.com` and `www.getkonnekt.com`. Copy the site key and secret key. | A leaked or bypassed staging widget cannot protect production. |
| Ably | A new app and a server key with **publish** and **token** capabilities. | Monthly message and MAU quotas are per app. |
| Web Push | New VAPID keys generated with `npm run vapid:keys` and stored only as secrets. | Rotating keys invalidates subscriptions; never share keys across environments. |
| Resend | A verified sending domain `getkonnekt.com` (see §3). A new API key restricted to sending. | Sender reputation and bounce handling stay separate. |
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
| `APP_URL` | `https://getkonnekt.com` (no trailing slash) | `PRODUCTION_APP_URL` | `APP_URL` |
| `DATABASE_URL` | Neon production project → **pooled** connection string | `PRODUCTION_DATABASE_URL` | `DATABASE_URL` |
| `DIRECT_URL` | Neon production project → **unpooled** connection string | `PRODUCTION_DIRECT_URL` | not needed at runtime |
| `AUTH_SECRET` | `openssl rand -base64 48` | `PRODUCTION_AUTH_SECRET` | `AUTH_SECRET` |
| `SESSION_TTL_DAYS` | `30` | optional | `SESSION_TTL_DAYS` |
| `RATE_LIMIT_MULTIPLIER` | `1` | optional | `RATE_LIMIT_MULTIPLIER` |
| `RESEND_API_KEY` | Resend → API Keys (sending only) | `PRODUCTION_RESEND_API_KEY` | `RESEND_API_KEY` |
| `EMAIL_FROM` | `Konnekt <hello@getkonnekt.com>` | `PRODUCTION_EMAIL_FROM` | `EMAIL_FROM` |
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
| `VAPID_PUBLIC_KEY` | `npm run vapid:keys` | `PRODUCTION_VAPID_PUBLIC_KEY` | `VAPID_PUBLIC_KEY` |
| `VAPID_PRIVATE_KEY` | `npm run vapid:keys` | `PRODUCTION_VAPID_PRIVATE_KEY` | `VAPID_PRIVATE_KEY` |
| `VAPID_SUBJECT` | `mailto:hello@getkonnekt.com` | `PRODUCTION_VAPID_SUBJECT` | `VAPID_SUBJECT` |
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
| `SMOKE_EMAIL_DOMAIN` / `SMOKE_DKIM_SELECTOR` | `getkonnekt.com` / `resend` | `PRODUCTION_EMAIL_DOMAIN`, `PRODUCTION_DKIM_SELECTOR` | — |
| `BACKUP_*` | Backup bucket credentials; see `docs/BACKUPS.md` | `PRODUCTION_BACKUP_*` | — |

`npm run check:env -- production` validates every name and shape above without
printing values, requires `APP_URL` to be the production host, and fails on a
staging variable such as `EMAIL_REDIRECT_TO`, `TURNSTILE_BYPASS=1` or
`SEED_PLATFORM_ADMIN_EMAIL`.

## 3. DNS records

Add these at the registrar/DNS host for `getkonnekt.com`. Leave Cloudflare's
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
| `TXT` | `_dmarc` | `v=DMARC1; p=quarantine; rua=mailto:dmarc@getkonnekt.com; adkim=s; aspf=s; pct=100` |

Start DMARC at `p=none` for the first week if you prefer to observe, then move
to `p=quarantine`. Do not put the Resend SPF record on the apex; it belongs on
the `send` return-path subdomain so it cannot conflict with any future apex mail.

### Security contact

`/.well-known/security.txt` is served from `public/.well-known/security.txt`.
Change its `Contact:` and `Expires:` lines to the address you supply
(`SECURITY_CONTACT_EMAIL` documents the same value for operators).

## 4. GitHub environment

Create a GitHub Environment named `production`:

1. **Settings → Environments → New environment → `production`.**
2. **Required reviewers**: add your account (and a second person if available).
   Every deploy, scaffold run and bootstrap pauses until one approves.
3. **Deployment branches and tags**: allow `main` and tags matching `v*` only.
4. Add every `PRODUCTION_*` secret in §2. Nothing is stored in the repository.

The deploy workflow refuses a ref that is not a `v*` tag or a full commit SHA
already on `main` with a green CI run, refuses without the typed confirmation,
and refuses without a successful backup run younger than 26 hours.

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
4. Approve the `production` environment review.
5. The workflow validates env, checks the Vercel variable names, requires a
   recent backup, migrates with `DIRECT_URL`, deploys the production project,
   and runs `npm run smoke:production -- https://getkonnekt.com`.

Nothing deploys to production automatically, and the staging workflow in
`.github/workflows/deploy.yml` is unchanged.
