# Observability

Pilot observability is deliberately small and privacy-first: errors, a minimal
liveness probe, and an external uptime monitor. There is no product analytics,
session replay, or request-body logging.

## Sentry

Sentry is configured for the server, edge and browser through
`sentry.server.config.ts`, `sentry.edge.config.ts` and
`instrumentation-client.ts`, loaded from `src/instrumentation.ts`. It is
**inert when the DSN is missing**: no SDK is initialised, no request is made,
and local/CI builds behave exactly as before.

| Setting | Value |
| --- | --- |
| Error sampling | 100% |
| Performance sampling | 5% (`tracesSampleRate: 0.05`) |
| `sendDefaultPii` | `false` |
| Session replay | never installed |
| Release | first 12 characters of the commit SHA (`VERCEL_GIT_COMMIT_SHA`) |
| Source maps | uploaded only when `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are present at build; deleted from the build output after upload |
| CSP | `connect-src` includes exactly `https://<SENTRY_INGEST_HOST>`; no wildcard |

### What the scrubber removes

`src/lib/observability/sentry-scrub.ts` runs in `beforeSend` and
`beforeBreadcrumb`:

- `event.message`, `event.logentry`, `event.extra`, attachments, modules and
  server name;
- the whole `user` object (id, email, username, IP);
- request cookies, body/data, query string, env and every header except
  `user-agent`, `accept-language`, `content-type` and `content-length`;
- every URL, transaction and stack-frame filename is reduced to a route
  template (`/inbox/[id]`, `/p/[id]`) with no origin, query or identifier;
- exception values become the error type only (the free-text value can contain
  a message body); stack-frame `vars` and `context_line` are dropped;
- breadcrumbs keep only category, level, timestamp, type and a templated
  navigation `from`/`to`;
- contexts keep only trace/runtime/browser/os/device; tags keep only
  environment/release/runtime/transaction.

`tests/unit/sentry-scrub.test.ts` feeds a message body, an email, a cookie, a
session id, an IP and a user id through the scrubber and asserts none of them
survive. It also proves Sentry is inert without a DSN.

### Adding the CSP host

Copy the host from the DSN (`https://o123.ingest.sentry.io` → host
`o123.ingest.sentry.io`) into `SENTRY_INGEST_HOST`. `check:env -- production`
refuses a scheme, path or wildcard.

## Health endpoints

| Endpoint | Access | Returns |
| --- | --- | --- |
| `/api/health` | operators; detailed readiness | database, schema, migration, adapter status. Never secret values. |
| `/api/health/public` | public | `{ status, buildId }` only. `200` when the database answers `SELECT 1`, `503` otherwise. |

The public endpoint is the one an external monitor should watch. It does not
reveal versions, migration names, table names or provider details.

## External uptime monitor (free)

Use any free HTTP monitor (for example UptimeRobot free, Better Stack free, or
a GitHub Actions schedule) with:

- URL `https://getkonnekt.com/api/health/public`
- Method `GET`, expected HTTP `200`, expected body contains `"status":"ok"`
- Interval 5 minutes, timeout 10 seconds
- Alert to your email, and a second alert contact if available
- Only the public endpoint; never send a session cookie or a secret

An alert means the public probe could not reach the app or the database. Follow
`docs/RUNBOOKS.md` (vendor outage sections).

## Scheduler heartbeat

The notification/announcements/account-purge scheduler runs as a GitHub Actions
schedule (`.github/workflows/staging-scheduler.yml` in staging; the production
scheduler is configured separately). Its heartbeat is the newest successful
run of that workflow:

```bash
gh run list --workflow=staging-scheduler.yml --limit 1 \
  --json conclusion,updatedAt,displayTitle
```

Readiness requires a successful scheduler run in the last 24 hours. If the
heartbeat is stale, notifications and scheduled announcements queue up; reads
still work and announcements publish lazily. The detailed health endpoint
does not expose scheduler state publicly.

## Logs

Application error logs use `redactedLogLine` / `loggableError`
(`src/lib/observability/log-redaction.ts`): only the error type and a bounded
code are written. Error messages, query strings, request bodies, emails, tokens
and content are never logged. `tests/unit/public-health-logging.test.ts` scans
the service error paths and fails if a raw error object or `error.message`
reaches `console.error`.

Vercel runtime logs may still contain platform metadata (status code, route,
duration); they do not contain request bodies. Do not add ad-hoc logging of a
request body, message or email.
