# Performance baseline and budgets

## Build size baseline

Measured by `npm run perf:build` on 2026-11-21 from a clean install with the hardened dependencies. First Load JS is the value Next reports for the route.

| Metric | Baseline |
| --- | ---: |
| Shared JS | **104 kB** |
| Middleware | **34.1 kB** (33.1 kB before the dependency-free boot assertion) |
| `/` (welcome) | **118 kB** |
| `/pulse` | **146 kB** |
| `/p/[id]` | **139 kB** |
| `/signup/[slug]` | **117 kB** |
| `/compose` | **133 kB** |
| `/admin/verification` | **108 kB** |
| `/communities` | **137 kB** (118 kB before Phase 2) |
| `/c/[slug]` | **152 kB** (new in Phase 2) |
| `/admin/communities` | **128 kB** (new in Phase 2) |

Phase 2 did not change the shared JS chunk (**104 kB**) or middleware (**34.1 kB**). The `/design/preview/[screen]` route grew from 220 kB to 249 kB because it now imports every community surface for screenshot review; it is development-only and not part of a student route.

`perf/baseline.json` is the source of truth. `npm run perf:build` builds production, writes `perf/current.json` and fails if a key route, shared JS or middleware grows more than **10%** over baseline. Updating the baseline is an explicit, reviewable change; the CI job prints the route and percentage that failed.

## Lighthouse baseline

Lighthouse CI runs mobile emulation with simulated slow 4G (`rttMs: 150`, `throughputKbps: 1638.4`) and 4x CPU slowdown against the local production server.

| Category | Threshold | Baseline |
| --- | ---: | ---: |
| Performance | ≥ 90 | **99** |
| Accessibility | ≥ 95 | **100** |
| Best Practices | ≥ 90 (warn) | **100** |
| SEO | ≥ 90 (warn) | **90** |
| LCP | — | **2.3 s** |
| CLS | — | **0** |
| TBT | — | **20 ms** |

The Phase 2 rerun kept all category scores unchanged (99/100/100/90). LCP moved from 2.0 s to 2.3 s within run variance; TBT measured 20 ms. The landing page remains the audited URL, so community route bundles are covered by the build-size budget rather than Lighthouse.

Lighthouse 12 removed the PWA category. CI checks installability explicitly: manifest with icons and start URL, plus a served service worker (`npm run check:pwa`).

## Dataset

The demo seed (`konnekt_dev`) contains 52 students/staff, ~530 posts (440 posts, 45 questions, 45 polls), 30 communities, community memberships, resources and moderation history. The query-plan regression test uses a dedicated tenant with **1,000 posts**, so it does not depend on the demo seed size.

## Query shape

The first Pulse page asks for 21 candidates (`20 + 1` to detect a next page), newest first:

```sql
SELECT id, "rankAt"
FROM "Post"
WHERE "universityId" = $1
  AND status = 'ACTIVE'
  AND (
    "audienceKind" = 'PUBLIC'
    OR "audiencePath" = ARRAY[$1]
    OR "audiencePath" = ARRAY[$1, $college]
    OR "audiencePath" = ARRAY[$1, $college, $faculty]
    OR "audiencePath" = ARRAY[$1, $college, $faculty, $department]
    OR "audiencePath" = ARRAY[$1, $college, $faculty, $department, $level]
  )
ORDER BY "rankAt" DESC, id DESC
LIMIT 21;
```

## EXPLAIN at 1,000 posts

`tests/integration/feed-plan.test.ts` creates the tenant and posts, runs `ANALYZE`, then asserts this plan. A representative run:

```text
Limit  (cost=0.28..5.91 rows=21 width=34) (actual time=0.024..0.048 rows=21.00 loops=1)
  Buffers: shared hit=4
  ->  Index Scan Backward using "Post_universityId_status_rankAt_id_idx" on "Post"
        (cost=0.28..268.52 rows=1000 width=34) (actual time=0.021..0.041 rows=21.00 loops=1)
        Index Cond: (("universityId" = '...'::text) AND (status = 'ACTIVE'::"PostStatus"))
        Filter: (("audienceKind" = 'PUBLIC'::"AudienceKind") OR ("audiencePath" = '{...}'::text[]) OR ...)
        Index Searches: 1
        Buffers: shared hit=4
Planning:
  Buffers: shared hit=117
Planning Time: 0.643 ms
Execution Time: 0.079 ms
```

What matters:

- `Index Scan Backward` on `Post_universityId_status_rankAt_id_idx`; no sort node.
- The limit stops after 21 matching rows; the audience predicate filters that scan.
- **4 shared buffers** and **0.079 ms** in the test tenant.
- The integrated test fails on a sequential scan or a different index.

## Indexes

Defined in `prisma/migrations/20261117220532_phase1_posts/migration.sql`:

| Index | Supports |
| --- | --- |
| `Post_universityId_status_rankAt_id_idx` | Feed first page, audience filter, keyset cursor |
| `Post_universityId_audienceKind_rankAt_idx` | Filtered feed tabs (level, department, public) |
| `Post_universityId_authorId_createdAt_idx` | Profile post lists |
| `Post_createdAt_idx` | New-post count and housekeeping |
| `PostHashtag_universityId_hashtagId_postId_idx` | Hashtag pages |
| `Report_universityId_status_createdAt_idx` | Moderation queue |
| `ModerationAction_universityId_targetType_targetId_idx` | Moderation history |
| `block_one_per_user`, `mute_one_per_user`, `report_one_per_user` | Relationship/report uniqueness |
| `Community_universityId_status_privacy_category_idx` | Discover by category and privacy |
| `Community_universityId_status_lastActivityAt_idx` | Trending and recent activity |
| `CommunityMember_universityId_userId_status_idx` | A student's joined-community set and feed filter |
| `CommunityMember_communityId_status_role_joinedAt_idx` | Member list and staff ordering |
| `Community_universityId_nameNormalized_key`, `Community_universityId_slug_key` | Name/slug uniqueness after lookalike normalization |
| `Post_universityId_communityId_status_rankAt_id_idx` | Community post page and pins, keyset ordered |
| `CommunityResource_universityId_communityId_status_category__idx` | Resource tab filters |
| `CommunityInvite_tokenHash_key` | Constant-time invite token lookup |
| `Community_name_trgm_idx`, `Community_description_trgm_idx` | Bounded community search |

## Community query shape

Community discovery and the community post page reuse the bounded keyset pattern. The post tab reads `Post` by `(universityId, communityId, status, rankAt, id)` and never falls back to an academic feed. Access is resolved once per request with a batched `CommunityMember` lookup, then applied as pure domain rules; the service does not issue per-card membership queries. Member lists are capped and cursor-paginated. Resource rows carry no public URL: downloads resolve a short-lived signature only after server-side access checks.

## Pagination and client work

Feed pages use a keyset cursor `(rankAt, id)`, not `OFFSET`, so page cost is proportional to page size and rows do not shift when new posts arrive. Only the latest Pulse page is cached in IndexedDB, keyed by user id. The service worker never caches `/api/*` or signed-in HTML. Attachments are re-encoded client-side where supported.

## Reproduce

```bash
npm run perf:build
npm run test:integration -- feed-plan
```

For a real deployment, run `LHCI_URL=https://staging.example npx lhci autorun` after warm-up and compare the plan, not just the absolute millisecond value.

## Phase 3 build snapshot

Measured with `npm run build` on 2026-11-25 after the Phase 3 pages landed:

| Metric | Baseline | Phase 3 |
| --- | --- | --- |
| Shared first-load JS | 104 kB | 104 kB |
| Middleware | 34.1 kB | 34.1 kB |
| `/events` | new | 4.0 kB page, 133 kB first load |
| `/official` | new | 4.5 kB page, 129 kB first load |
| `/events/[id]` | new | 8.6 kB page, 131 kB first load |
| `/events/[id]/dashboard` | new | 7.4 kB page, 126 kB first load |
| `/events/[id]/scan` | new | 6.5 kB page, 125 kB first load |
| `/events/[id]/ticket` | new | 11.0 kB page, 126 kB first load (QR renderer is route-local) |
| `/admin/events` | new | 3.1 kB page, 122 kB first load |
| `/admin/places` | new | 4.1 kB page, 119 kB first load |
| `/admin/official` | new | 6.1 kB page, 125 kB first load |
| `/admin/announcements` | new | 3.0 kB page, 121 kB first load |

The QR renderer is route-local to the ticket screen. Shared JS and middleware are
unchanged, so Pulse, auth, signup and the Phase 2 community routes keep their
previous budgets. The extra page weight is entirely in the new event routes.

## Phase 4 build snapshot

Measured with `npm run build` on 2026-12-06 after the Phase 4 pages landed. The
entry is the first-load JS reported by the build budget script.

| Metric | Phase 3 | Phase 4 |
| --- | --- | --- |
| Shared first-load JS | 104 kB | 104 kB |
| Middleware | 34.1 kB | 34.5 kB |
| `/inbox` | new | 138 kB first load |
| `/inbox/[id]` | new | 136 kB first load |
| `/inbox/[id]/info` | new | 130 kB first load |
| `/admin/message-reports` | new | 121 kB first load |

Shared JS is unchanged. The 0.4 kB middleware increase is the `/inbox` and
message API matcher list. The thread route is the largest new screen because it
carries the composer, reaction sheet, image cropper and report sheet; the
messaging provider is mounted per route group rather than in the root layout, so
Pulse, auth and the Phase 3 event routes keep their previous budgets. Realtime
payloads stay pointer-only; see `docs/CAPACITY.md` for the invocation math.

## Wire-level follow-up (1 December 2026)

The previous harness delayed every TCP chunk, inflating a query split into
Parse/Bind/Execute packets into several latencies. `scripts/perf-wire-proxy.mjs`
now delays **server replies** and counts `ReadyForQuery` messages. A warm
`SELECT 1` is exactly one reply.

Before the fix, a Pulse feed with 10 Prisma queries cost 39-40 replies. The
tenant extension did not open per-query transactions (2 transaction statements
total, no `SET`), and no new connections were opened after warm-up. The cost
was extended-protocol waits and nested relation queries.

Replacing the session read with one simple-protocol statement and streaming the
Pulse shell produced these medians at +60 ms:

| Journey | Before | After |
| --- | ---: | ---: |
| Pulse feed | 1777 ms / 40 replies | **558 ms / 20 replies** |
| Events hub | 1023 ms / 29 | **471 ms / 20** |
| Communities hub | 1158 ms / 44 | **656 ms / 37** |
| Post detail | 1670 ms / 39 | **626 ms / 21** |
| Community page | 2361 ms / 85 | **1067 ms / 57** |
| Profile | 2145 ms / 69 | **681 ms / 39** |

At +200 ms the feed is 1647 ms / 19 replies and events 1438 ms / 18 replies.
Both meet the TTFB target (2 s); Communities is 2279 ms / 40 and does not. The
≤8-reply target is still open because each Prisma model query still pays an
extended-protocol handshake. See `docs/PERFORMANCE-LEDGER.md`.

## Staging cold start (1 December 2026)

Deployed at `https://konnekt-remake.vercel.app`, region `fra1`, after the latest
successful Deploy workflow. `/api/health` is unauthenticated and checks the
database, schema and required services, so it exercises the same cold path as a
page without needing a session.

| Probe | TTFB |
| --- | ---: |
| First request after >6 minutes idle | **0.900 s** |
| Second request, 2 s later | 0.329 s |
| Third request, 2 s later | 0.295 s |
| Warm reference before the idle window | 0.301 s |

The first request after idle adds about **0.6 s** over warm; there is no 5–10 s
function boot. This is one probe, not a percentile. Reproduce with:

```bash
curl -sS -o /dev/null -w 'ttfb=%{time_starttransfer}s\n' \
  https://konnekt-remake.vercel.app/api/health
```

A true cold measurement must be taken after Vercel and Neon have both idled for
more than five minutes; the 0.900 s figure includes Neon compute wake because
the health route issues a query. No keep-warm cron is added (it would consume
Neon free compute).

## Staging region check (1 December 2026)

`Staging diagnostics` run `46556012871` confirms the deployed function is in
**fra1**, with Neon in **eu-central-1**:

```json
{"functionRegion":"fra1","databaseRegion":"eu-central-1","redisRegion":null,
 "database":{"coldMs":638.6,"warmMs":1.89,"samples":5},
 "redis":{"coldMs":39.16,"warmMs":3.4,"samples":5}}
```

The warm database round trip fell from **91.63 ms** (iad1) to **1.89 ms**, and
Redis from **97.62 ms** to **3.4 ms**. Redis still reports no region segment
from its host name, but the 3.4 ms warm ping is consistent with the same
datacentre. Endpoint-level `PERF_TRACE` timings for feed/events/communities
still need an authenticated staging probe; the diagnostics workflow only calls
the region endpoint.

## Audience levels stay inside the feed index (3 December 2026)

On the `konnekt_load` database (1,000 posts, 60 users, audience migration
applied), `EXPLAIN (ANALYZE, BUFFERS)` for the first page of `feedScopeWhere`
still starts from the existing index:

```text
Index Scan Backward using "Post_universityId_status_createdAt_id_idx"
  (cost=0.28..8.30 rows=1 width=...)
  (actual time=0.020..0.120 rows=24 loops=1)
  Buffers: shared hit=24
Execution Time: 0.142 ms
```

The level predicate (`audienceLevels = '{}'::int[] OR <viewer level> = ANY(audienceLevels)`)
is evaluated against rows the index already returns; there is no extra sort,
no sequential scan and the feed still uses the same round-trip budget. The
supporting reach count uses `User_departmentNodeId_level_status_idx` and
`Post_audiencePath_gin` for advanced scope filters.

## Notification reads and dispatcher (December 2026)

- **Bell count.** `GET /api/notifications/count` is an authenticated, ETag/304
  read. A warm count is one personal `count`, one announcement `count` and two
  audience post counts (level and department) — four indexed queries. It never
  touches Redis and it is rate-limited in the per-instance memory layer.
- **Center.** The first page loads personal rows, one visible-announcement page
  and the two audience counters, then batches the visibility re-check into
  four queries (posts, conversation memberships, events, communities) plus one
  community-access map. No N+1 per row.
- **Dispatcher.** A run loads at most 50 pending outbox rows, claims each with
  one conditional update, and loads recipients and preferences per row. A push
  adds one subscription read per delivered user, not per notification. The
  five-minute schedule is 8,640 invocations/month; there is no per-recipient
  work in the producing request.
- **Aggregates.** Audience aggregates read at most 50 scope counters and send at
  most 500 pushes per scope per run; background jobs, never request-path work.
