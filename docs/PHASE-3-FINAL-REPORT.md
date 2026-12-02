# Phase 3 completion report

Date: 1 December 2026. Scope: PR A–PR F only. Phase 4 was not started. No
security control, tenancy invariant, test, threshold or baseline was lowered.

## Pull requests

| PR | Branch | What shipped | State |
| --- | --- | --- | --- |
| A | `feat/pr-a-admin-safety` | Guarded recovery, platform people directory, authority matrix, session/app gate | Merged `ca8a1f8` (#43) |
| B | `feat/pr-b-real-user-monitoring` | Aggregate-only RUM, platform dashboard/CSV, privacy version | Merged `493811f` (#44) |
| C | `feat/pr-c-tab-cache` | Viewer-scoped tab cache for Pulse, Events and Communities | Merged `ec69dbe` (#45) |
| D | — | Raw-SQL loaders for Communities, community page and profile | **Not implemented** |
| F | `feat/pr-f-ui-handoffs` | Campus login, review-time hints, audit seed, copy fix | Merged `7198c21` (#46) |
| E | `feat/pr-e-cold-start` | Cold-start measurement, this report | Docs only |

## Admin safety (PR A)

- `workflow_dispatch` recovery job bound to the protected `staging`
  environment; restores an existing account only, is idempotent and audited.
- `/platform/users` directory and detail page, with status/role actions routed
  through one service, strict rank checks, required audit reasons and session
  revocation. The existing database guard still rejects removing or suspending
  the last active platform admin.
- Suspending a platform admin keeps their platform sessions; shared app APIs
  reject suspended sessions and the university console redirects them.
- Generated authority matrix (`docs/AUTHORITY-MATRIX.md`) checked by
  `npm run check:authority` in CI.
- Browser coverage: `/platform/users` visibility for platform/admin/reviewer/
  student, last-admin controls, unknown person 404, suspended-account surface,
  appeal and logout.

### Recovery setup

`docs/STAGING.md` section 13 lists the required `staging`-environment secrets
and the reviewer steps. The job never prints or stores secret values.

## Monitoring and privacy (PR B)

- Aggregate histograms only: one row per route template, metric, hour,
  connection class and region. No user id, session id, URL with ids, IP or
  user agent is stored.
- In-memory until a once-per-minute flush; 30-day retention.
- Data-saver, offline and no-beacon sessions are not measured at all.
- `/platform/performance` and CSV export; privacy policy version `2026-12-01`
  and an architecture section describe the collection.

## Cache coverage (PR C)

- Cache keys now include a viewer-scope token derived from user updates,
  community memberships, blocks, mutes and role assignments.
- Pulse feed, Events hub and Communities hub read through the account-scoped
  cache. A successful mutation clears tab payloads, so blocks and membership
  changes show on the next read. Logout deletes the client cache database.
- Browser coverage asserts one Events request for a revisited tab inside the
  freshness window and that logout removes cached account data.
- **Gap:** profile, post detail and community pages remain server-rendered and
  are not wired to the tab cache.

## Raw loaders and round trips (PR D)

Not implemented in this pass. `docs/PERFORMANCE-LEDGER.md` therefore still
records the remaining Prisma round-trip gap:

| Journey | Before wall @60 ms | After wall @60 ms | Replies after |
| --- | ---: | ---: | ---: |
| Pulse feed | 1777 ms | 558 ms | 20 |
| Events hub | 1023 ms | 471 ms | 20 |
| Communities hub | 1158 ms | 656 ms | 37 |
| Post detail | 1670 ms | 626 ms | 21 |
| Community page | 2361 ms | 1067 ms | 57 |
| Profile | 2145 ms | 681 ms | 39 |

The ≤8-reply target and the Communities TTFB target remain unmet. No raw-SQL
loader, differential test or relation-join stability plan was added.

## Cold starts (PR E)

`/api/health` on the deployed staging origin, `fra1`, after more than six
minutes idle:

| Probe | TTFB |
| --- | ---: |
| First request after idle | 0.900 s |
| Second request | 0.329 s |
| Third request | 0.295 s |
| Warm reference | 0.301 s |

The first request adds about 0.6 s over warm and includes the Neon wake query.
No keep-warm cron was added. See `docs/PERFORMANCE.md` for the command.

## Decisions

All decisions are recorded in `DECISIONS.md`: guarded recovery rather than a web
route; one platform-account service; suspended platform admins keep platform
sessions; aggregate-only RUM; no measurement for data saver/offline; viewer
scope in cache keys; campus slug cookie; ten-decision review-hint minimum.

## Tests and CI

- Baseline `main` at `8774a0f`: typecheck, lint, migrations, invariants,
  277 unit, 77 integration and 51 e2e.
- PR A CI: unit 282, integration 83, e2e 55.
- Final `main` after PR F: **291 unit, 84 integration, 58 e2e** discovered, 0 skipped. The checked floor is 286/83/58.
- PR B adds RUM unit/integration tests and reuses the raised floor after A.
- PR C adds the viewer-scope unit test and two cache browser tests.
- PR F adds campus/review-hint tests, one login browser test and the deletion
  audit route.
- The E2E job runs one worker; the dev server heap was raised after Next
  restarted at its old memory threshold mid-suite.

## Unresolved

1. PR D raw loaders and their differential/budget tests are not done.
2. Profile, post-detail and community pages are not in the tab cache.
3. The signup-step audit screenshots are not minted; only the deletion-pending
   audit account/route was seeded.
4. No visual screenshot review was performed in this pass.
5. Staging cold start is one health-endpoint probe, not a percentile.
