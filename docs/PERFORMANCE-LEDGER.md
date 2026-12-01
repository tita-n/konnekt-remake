# Wire round-trip ledger

The proxy delays **server replies**, not TCP chunks. `roundTrips` is the count of `ReadyForQuery` replies plus authentication requests. Before = main at `52b8d0b`; after = one simple-protocol session read, relation joins and streamed Pulse shell.

| Journey | Before RT @0/60/120/200 | After RT @0/60/120/200 | Before wall @0/60/120/200 | After wall @0/60/120/200 |
| --- | --- | --- | --- | --- |
| Pulse feed, first page | 38 / 40 / 42 / 20 | 20 / 20 / 19 / 19 | 54.39063699999997 / 1776.7414239999998 / 3443.2695849999873 / 1646.9854019999912 ms | 40.514708000000155 / 557.7869370000008 / 886.6763470000005 / 1647.358131999994 ms |
| Communities hub | 42 / 44 / 47 / 39 | 36 / 37 / 40 / 40 | 54.329947000000175 / 1157.5960209999976 / 2358.1207300000096 / 2247.6514559999923 ms | 45.201616999999715 / 656.3961410000011 / 1503.0731799999994 / 2278.959774000017 ms |
| Events hub | 29 / 29 / 28 / 19 | 19 / 20 / 18 / 18 | 43.398817000000236 / 1023.4429490000039 / 2002.1288810000115 / 1435.533854999987 ms | 36.826797000000624 / 471.2335920000005 / 880.7645279999997 / 1438.3204039999982 ms |
| Post detail | 37 / 39 / 33 / 24 | 21 / 21 / 21 / 22 | 66.11837600000035 / 1670.482680000001 / 2498.1380809999973 / 2286.8800540000084 ms | 50.991116999999576 / 625.9495129999996 / 1145.1931919999988 / 2096.1711649999925 ms |
| Community page | 82 / 85 / 87 / 60 | 54 / 57 / 55 / 58 | 95.3863539999993 / 2360.8688790000015 / 4741.89203800002 / 3884.701648999995 ms | 66.55059600000004 / 1066.6722670000017 / 2255.086255999995 / 3701.887418999977 ms |
| Profile | 70 / 69 / 60 / 39 | 39 / 39 / 38 / 40 | 125.3117029999994 / 2145.2535320000025 / 3076.2358959999983 / 2131.0060829999857 ms | 126.89184299999943 / 680.7536689999979 / 1309.146961999999 / 2297.0118030000012 ms |

## Hypothesis results

| # | Hypothesis | Verdict | Evidence |
| --- | --- | --- | --- |
| H1 | `tenantDb` wraps each query in BEGIN/SET/COMMIT | **False** | Feed showed 2 transaction statements for 9-10 queries, and 0 SET/set_config. |
| H2 | New connection/TLS/auth per request | **False** | Warm journeys showed 0 new connections, startups and auth requests. |
| H3 | Nested relation loads issue extra queries | **True** | A feed page made 9-10 Prisma queries before the fix; profile made 16+. |
| H4 | Extended protocol adds a wire wait per model query | **True** | 10 Prisma queries cost 39-40 replies; warm `SELECT 1` costs exactly 1. |
| H5 | Redis or limiter on reads | **False** | Redis commands were 0 for every read journey. |
| H6 | Sequential auth/layout and repeated viewer scope | **True** | Session+roles+university+department was 5 replies; layout loads viewer, trending and official before the page. |
| H7 | No streaming; TTFB waits for all widgets | **True** | Pulse TTFB tracked the feed/event/banner work. The page now streams a shell with Suspense. |
| H8 | Audit/counter writes on response path | **Partial** | Detail/write journeys show 4-6 transaction statements; ordinary reads show none. |

## Harness validation

`npm run perf:wire:validate` runs a warm `SELECT 1` through the proxy at 60 ms and asserts **exactly one** reply round trip. The old proxy delayed every chunk, so one query split into Parse/Bind/Execute packets paid several latencies; the new proxy charges one reply.

## Remaining gap

The ≤8 round-trip target is not met on the full page journeys. Feed/events are at 18-21 replies and still meet the 0.7 s / 2 s TTFB targets because each reply is cheap; Communities remains at ~40 replies and misses both TTFB targets. The remaining cost is Prisma model queries, each of which still pays an extended-protocol handshake. Collapsing them needs raw single-statement loaders, which was not completed in this pass.
