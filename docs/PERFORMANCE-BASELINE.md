# Performance baseline (stabilization pass, November 2026)

Measured **before** any optimization in this pass, on the VPS, against a local
production build (`npm run build && npm start`) with the demo seed (500 posts,
30 communities, 11 events) and a local PostgreSQL 15 container. The point is to
rank causes, not to promise a production latency. Staging is measured separately
with the diagnostics workflow because vendor regions and cold starts differ.

## Method

- `scripts/perf-journeys.mjs` creates a real database session for
  `student@nova.edu.ng`, calls the same API endpoints the app uses with
  `x-perf-trace`, and records the median of five warm requests: wall time
  (TTFB), server total, database queries, Redis commands and payload bytes from
  `Server-Timing`.
- `scripts/perf-browser.mjs` drives Chromium (390×844) with CDP network
  emulation: **200 ms added latency, 1.6 Mbps down, 4× CPU slowdown**, and
  records navigation TTFB and first contentful paint.
- Cold-versus-warm was not reproducible locally: local Postgres never scales to
  zero. The cold probe belongs on staging (`staging-diagnostics.yml` plus a
  >5-minute idle) and is listed as a manual step below.
- No secrets are read or printed. The trace is inert without `PERF_TRACE_SECRET`.

## Warm API journeys (local, median of 5)

| Journey | Status | Wall | Server | DB queries | Redis commands | Payload |
| --- | --- | --- | --- | --- | --- | --- |
| Pulse feed, first page | 200 | 21.4 ms | 16.0 ms | **12** | 0 | 9.6 kB |
| Pulse feed, next page | 200 | 19.1 ms | 13.5 ms | **13** | 0 | 10.1 kB |
| Communities hub | 200 | 23.5 ms | 18.9 ms | **25** | 0 | 12.4 kB |
| Events hub | 200 | 33.3 ms | 27.1 ms | **15** | 0 | 12.8 kB |
| Event detail (participant) | 404 in this seed sample | 13.2 ms | 8.3 ms | 11 | 0 | — |
| Pulse page (server-rendered HTML) | 200 | 58.7 ms | — | — | — | **355 kB** |
| Welcome page | 200 | 19 ms | — | — | — | 41 kB |
| Login page | 200 | 15 ms | — | — | — | 24 kB |

The 3-round-trip target in the brief is missed by **4–8×** on every list
endpoint. Local query time is small, so today's perceived slowness on a phone is
dominated by serialized round trips over a distant database plus the client
waterfall, not by Postgres CPU.

## Throttled browser journeys (local, profile above)

| Journey | TTFB | FCP | First-load JS (build output) |
| --- | --- | --- | --- |
| Welcome | 264 ms | 1076 ms | 118 kB |
| Login | 466 ms | 948 ms | 118 kB |
| Pulse | 57 ms (client nav) | 552 ms | 118 kB |
| Communities hub | 216 ms | 284 ms | 118 kB |
| Events hub | 224 ms | 300 ms | 118 kB |

## Ranked bottlenecks and causes

1. **Chatty feed reads (12–13 queries).** `getFeed` loads relationships,
   joined communities, the page, the community-access map, viewer state and poll
   votes as separate awaits, then serializes. Several of those are independent
   but sequential. This is the first target for a single-query loader and
   per-request `cache()`.
2. **Communities hub: 25 queries.** Discovery plus membership, categories and
   per-community metadata are loaded separately. This is the worst offender and
   explains the slow first tap on the Communities tab.
3. **Sequential auth waterfall.** `socialApi` does session lookup, then
   `loadSocialViewer` (user + academic lineage + relationships) before the
   endpoint's own queries start. Every request pays it before useful work.
4. **355 kB of server-rendered Pulse HTML.** The first feed page ships the full
   post payload plus shell in one document. It is re-sent on every navigation
   and on a 1.6 Mbps link costs most of a second.
5. **Session lookup is not cached.** At 5,000 users this is one indexed query
   per request, but it sits in front of everything and prevents sharing a
   cacheable feed computation.
6. **No shared feed cache.** Every viewer recomputes the same public posts.
7. **Image delivery:** demo images are SVG/local; production Cloudinary URLs
   are passed through without a fixed named-transformation width set. This will
   multiply transformations and bandwidth at scale.
8. **Rate limiting calls Redis for every limited action**, even when a local
   bucket would be enough, and has no in-memory burst layer.

## Region findings (staging)

`Staging diagnostics` ran successfully on 28 November 2026 (GitHub Actions run
`46142902923`) with `PERF_TRACE_SECRET` present:

```json
{"functionRegion":"iad1","databaseRegion":"eu-central-1","redisRegion":null,
 "database":{"coldMs":938.97,"warmMs":91.63,"samples":5},
 "redis":{"coldMs":136.45,"warmMs":97.62,"samples":5}}
```

The function ran in Vercel's default `iad1` (US East) while Neon and Upstash are
in `eu-central-1` (Frankfurt). A warm `SELECT 1` took **91.6 ms** and a warm
Redis ping **97.6 ms**; those are Atlantic round trips, not compute time. The
Redis region is reported as null because the diagnostic only prints the region
segment of the configured REST host, and the staging host does not carry one.

Vendor checks (documentation, 28 November 2026):

- Vercel supports `fra1` (Frankfurt), `lhr1` (London), `cdg1` (Paris) and
  `cpt1` (Cape Town / `af-south-1`). Hobby allows one function region.
- Neon supports US/EU/Asia/São Paulo, including `aws-eu-central-1` (Frankfurt)
  and `aws-eu-west-2` (London). It has **no African region**.
- Upstash can be created with `af-south-1` as its primary region; its global
  read replicas are documented in EU Frankfurt/London/Ireland, not Africa.

Decision: put functions in **`fra1`**, in the same datacentre as the existing
Neon project. Cape Town would shorten the last mile to Nigerian users but add a
transcontinental function-to-database hop on every query, which is the larger
cost today. `vercel.json` now declares `"regions": ["fra1"]`. No Neon data
migration is needed because the database is already in `eu-central-1`.

The Redis instance must also be created in `eu-central-1`; rate-limit keys are
ephemeral, so recreating an instance in the matching region loses no durable
data. See DECISIONS.md for the exact environment steps.

## Cold-start plan

Do not add a keep-warm cron. Neon free compute would be consumed. The app shell
and skeletons render from the static service-worker precache, and the client
sends one lightweight warm-up request on open so the database wakes while the
shell paints. Measure the >5-minute idle case on staging after PR4.

## Injected latency harness

`scripts/perf-latency-proxy.mjs` is a local fixed-latency TCP proxy (and an HTTP
proxy for the Upstash REST endpoint). `scripts/perf-latency-journeys.mjs` runs
the same journeys four times against a fresh production server, with Postgres
and Redis each behind a proxy adding **0, 60, 120 and 200 ms** in both
directions. It also records the maximum number of instrumented database calls
that were in flight at once (depth), not just the call count.

```bash
npm run build
npm run perf:latency   # writes perf/latency.json and perf/latency-<n>ms.json
```

The measured table is filled in below after the local run. `db depth` comes
from the same Prisma extension that feeds `Server-Timing`; a depth of 1 means
the request is serialized, while a higher value identifies parallel queries
that a single round trip can hide.

### Injected-latency results (local, 29 November 2026)

Median of five warm requests per latency. TTFB is the client wall time; server
numbers are from `Server-Timing`. Query counts include every instrumented
Prisma call on the request path.

| Journey | 0 ms: TTFB / server / q / depth | 60 ms: TTFB / server / q / depth | 120 ms: TTFB / server / q / depth | 200 ms: TTFB / server / q / depth |
| --- | --- | --- | --- | --- |
| Pulse feed, first page | 65.9 / 57.8 / 15 / 6 | 3609.2 / 3598.3 / 15 / 6 | 6868.9 / 6856.2 / 15 / 6 | 13741.4 / 13731.9 / 15 / 6 |
| Pulse feed, next page | 55.9 / 49.8 / 16 / 7 | 3396.0 / 3388.2 / 16 / 7 | 7851.6 / 7844.0 / 16 / 7 | 10117.4 / 10106.6 / 16 / 7 |
| Communities hub | 54.5 / 46.0 / 24 / 7 | 2437.5 / 2429.0 / 24 / 7 | 5193.8 / 5171.4 / 24 / 6 | 8512.9 / 8503.9 / 24 / 6 |
| Events hub | 71.9 / 61.4 / 14 / 5 | 3313.0 / 3294.6 / 14 / 5 | 6136.8 / 6125.9 / 14 / 5 | 10526.8 / 10510.4 / 14 / 5 |
| Pulse page (HTML) | 121.3 ms | 3480.1 ms | 6663.3 ms | 9824.2 ms |

Read at 60 ms of added latency, a single Pulse feed request spends 3.6 s on the
server and 15 queries of it are never more than six deep. The 3-round-trip
target is therefore missed by about 5×, and the depth numbers show it is not just
parallelism waiting to be unlocked: even collapsing every concurrent group into
one round trip leaves three sequential ones. This is the input for PR B.

Welcome and login are static/server-rendered pages and stay flat (22–44 ms)
regardless of database latency, which confirms the cost is data access, not
rendering.

## Re-measurement

After PR4 run the same two scripts and record the second table in this file.
Budgets: feed/detail server p95 < 200 ms, ≤3 database round trips per list or
detail request, first useful paint from cache < 1 s, feedback within 100 ms.

### Second measurement — 27 November 2026, after PR2/PR3/PR4

Same script, same local production build, warm, on `konnekt_dev`:

| Journey | Wall | Server | DB queries | Redis | Bytes |
| --- | --- | --- | --- | --- | --- |
| Welcome | 16.0 ms | 0 ms | 0 | 0 | 41,063 |
| Login | 13.5 ms | 0 ms | 0 | 0 | 24,421 |
| Pulse feed (first) | 27.0 ms | 21.9 ms | 12 | 0 | 9,627 |
| Pulse feed (next page) | 33.0 ms | 27.4 ms | 13 | 0 | 10,133 |
| Communities hub | 35.6 ms | 29.9 ms | 25 | 0 | 17,020 |
| Events hub | 34.9 ms | 29.2 ms | 15 | 0 | 13,647 |
| Pulse page (HTML) | 65.9 ms | — | — | — | 360,528 |

These are within run-to-run noise of the first table. **No query-count reduction
is claimed**: the academic-tree cache removes one full-tree query on repeat
requests inside 60 s, but the three measured journeys still load a viewer-scoped
department per request, and they do not repeat that tree load within one run.
The 3-round-trip target is still not met (12 / 25 / 15 queries) and needs the
shared read model described in DECISIONS.md, which was not built in this pass.

## Composer typing and text-post latency (reposts and drafts)

Measured on 27 November 2026 against the local e2e development server, Chromium
390 × 844, with the CDP `Emulation.setCPUThrottlingRate` set to **4×**.

### Composer keystroke latency

The first pass rendered the whole composer on every keystroke:
65 keystrokes averaged **78.0 ms**, p95 **105.2 ms** (max 114 ms). Removing the
per-keystroke deferred render moved p95 to 86.2 ms, still over target. The editor
now owns its text in a memoised `BodyEditor`; the parent receives the value
through a ref immediately and commits state after 150 ms. Mention/hashtag
parsing is debounced by 400 ms rather than deferred on every key.

| Run | Avg | p95 | Max | Target |
| --- | --- | --- | --- | --- |
| Before (deferred render per key) | 78.0 ms | 105.2 ms | 114.0 ms | < 50 ms |
| After memoised editor + debounced parsing | **16.5 ms** | **19.2 ms** | 31.5 ms | < 50 ms |

### Warm text-post server time

Fourteen warm `POST /api/posts` requests from the same run, after discarding two
cold dev-compile outliers (791/794 ms): median **113 ms**, p95 **253 ms**, max
253 ms. This includes the route, idempotency lookup, transaction, hashtag/mention
sync and draft deletion, and is within the **< 300 ms** target. It is a dev-server
measurement, not a staging p95; the staging diag numbers remain pending.

### After PR B — collapsed waves (29 November 2026)

Same harness, same local production build, after removing the session→user
waterfall and merging independent reads in the feed, communities and events
hubs.

| Journey | 60 ms: TTFB / queries / depth / waves | 200 ms: TTFB / queries / depth / waves |
| --- | --- | --- |
| Pulse feed, first page | 3708.7 / 11 / 5 / 3 | 12556.0 / 11 / 5 / 3 |
| Pulse feed, next page | 2111.7 / 11 / 5 / 3 | 8902.7 / 11 / 5 / 3 |
| Communities hub | 1764.7 / 22 / 9 / 5 | 7712.1 / 22 / 8 / 4 |
| Events hub | 2248.1 / 12 / 6 / 3 | 8080.2 / 12 / 6 / 3 |
| Pulse page (HTML) | 2609.1 | 8552.9 |

The feed and events hub now use three sequential waves, and the session is one
indexed read. The raw query count only fell from 15 to 11 (feed) and 24 to 22
(communities), so the **≤3 queries per journey** target is still not met; the
wave target is. The injected proxy adds latency to every Postgres protocol
message, which is why a three-wave request still takes seconds even though it
has only three waves. That is the honest read: the remaining cost is query
count and per-query protocol traffic, not just parallelisation.

Communities remains at four to five waves because trending/suggested each load
their own candidate rows. That needs a shared read model, not another
`Promise.all`.
