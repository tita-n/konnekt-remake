# Wire round-trip ledger

Measured by the Postgres wire proxy. **roundTrips** counts server `ReadyForQuery`
replies (plus authentication requests); **data** counts Parse/Query statements;
**tx** counts BEGIN/COMMIT/ROLLBACK/SAVEPOINT; **set** counts SET/set_config.
Values are the median of warm samples. Writes use one sample.

## 0 ms added RTT

| Journey | Status | Wall | Round trips | Data | Tx | Set | Conn | Startup/Auth | Prisma q | Trace rounds | Redis | Bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| welcome | 200 | 29.8 ms | **0** | 0 | 0 | 0 | 0 | 0/0 | 0 | 0 | 0 | 41068 |
| login | 200 | 22.4 ms | **0** | 0 | 0 | 0 | 0 | 0/0 | 0 | 0 | 0 | 24188 |
| Pulse feed, first page | 200 | 54.4 ms | **38** | 16 | 2 | 0 | 0 | 0/0 | 10 | 3 | 0 | 7989 |
| Post detail | 200 | 66.1 ms | **37** | 12 | 2 | 0 | 0 | 0/0 | 0 | 0 | 0 | 60115 |
| Create post | 201 | 50.9 ms | **16** | 4 | 2 | 0 | 0 | 0/0 | 0 | 0 | 0 | 50 |
| Communities hub | 200 | 54.3 ms | **42** | 14 | 2 | 0 | 0 | 0/0 | 22 | 4 | 0 | 13515 |
| Community page | 200 | 95.4 ms | **82** | 25 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 119891 |
| Events hub | 200 | 43.4 ms | **29** | 7 | 2 | 0 | 0 | 0/0 | 12 | 3 | 0 | 9337 |
| Event detail | 200 | 73.2 ms | **55** | 11 | 6 | 0 | 0 | 0/0 | 0 | 0 | 0 | 84300 |
| RSVP | 200 | 47.1 ms | **26** | 6 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 113 |
| Profile | 200 | 125.3 ms | **70** | 17 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 637539 |

## 60 ms added RTT

| Journey | Status | Wall | Round trips | Data | Tx | Set | Conn | Startup/Auth | Prisma q | Trace rounds | Redis | Bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| welcome | 200 | 36.3 ms | **0** | 0 | 0 | 0 | 0 | 0/0 | 0 | 0 | 0 | 41068 |
| login | 200 | 29.7 ms | **0** | 0 | 0 | 0 | 0 | 0/0 | 0 | 0 | 0 | 24188 |
| Pulse feed, first page | 200 | 1776.7 ms | **40** | 18 | 2 | 0 | 0 | 0/0 | 10 | 3 | 0 | 7718 |
| Post detail | 200 | 1670.5 ms | **39** | 14 | 2 | 0 | 0 | 0/0 | 0 | 0 | 0 | 60115 |
| Create post | 201 | 914.1 ms | **17** | 5 | 2 | 0 | 0 | 0/0 | 0 | 0 | 0 | 50 |
| Communities hub | 200 | 1157.6 ms | **44** | 16 | 2 | 0 | 0 | 0/0 | 22 | 4 | 0 | 13515 |
| Community page | 200 | 2360.9 ms | **85** | 28 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 119891 |
| Events hub | 200 | 1023.4 ms | **29** | 7 | 2 | 0 | 0 | 0/0 | 12 | 3 | 0 | 9337 |
| Event detail | 200 | 1474.2 ms | **55** | 11 | 6 | 0 | 0 | 0/0 | 0 | 0 | 0 | 84300 |
| RSVP | 200 | 1400.6 ms | **27** | 7 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 113 |
| Profile | 200 | 2145.3 ms | **69** | 16 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 634152 |

## 120 ms added RTT

| Journey | Status | Wall | Round trips | Data | Tx | Set | Conn | Startup/Auth | Prisma q | Trace rounds | Redis | Bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| welcome | 200 | 32.1 ms | **0** | 0 | 0 | 0 | 0 | 0/0 | 0 | 0 | 0 | 41068 |
| login | 200 | 20.9 ms | **0** | 0 | 0 | 0 | 0 | 0/0 | 0 | 0 | 0 | 24188 |
| Pulse feed, first page | 200 | 3443.3 ms | **42** | 19 | 2 | 0 | 0 | 0/0 | 10 | 3 | 0 | 7718 |
| Post detail | 200 | 2498.1 ms | **33** | 8 | 2 | 0 | 0 | 0/0 | 0 | 0 | 0 | 60115 |
| Create post | 201 | 1626.4 ms | **16** | 4 | 2 | 0 | 0 | 0/0 | 0 | 0 | 0 | 50 |
| Communities hub | 200 | 2358.1 ms | **47** | 19 | 2 | 0 | 0 | 0/0 | 22 | 5 | 0 | 13515 |
| Community page | 200 | 4741.9 ms | **87** | 28 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 119891 |
| Events hub | 200 | 2002.1 ms | **28** | 6 | 2 | 0 | 0 | 0/0 | 12 | 3 | 0 | 9337 |
| Event detail | 200 | 2624.9 ms | **56** | 12 | 6 | 0 | 0 | 0/0 | 0 | 0 | 0 | 84299 |
| RSVP | 200 | 2490.0 ms | **25** | 5 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 113 |
| Profile | 200 | 3076.2 ms | **60** | 7 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 631535 |

## 200 ms added RTT

| Journey | Status | Wall | Round trips | Data | Tx | Set | Conn | Startup/Auth | Prisma q | Trace rounds | Redis | Bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| welcome | 200 | 24.9 ms | **0** | 0 | 0 | 0 | 0 | 0/0 | 0 | 0 | 0 | 41068 |
| login | 200 | 22.8 ms | **0** | 0 | 0 | 0 | 0 | 0/0 | 0 | 0 | 0 | 24188 |
| Pulse feed, first page | 200 | 1647.0 ms | **20** | 8 | 2 | 0 | 0 | 0/0 | 10 | 3 | 0 | 7718 |
| Post detail | 200 | 2286.9 ms | **24** | 9 | 2 | 0 | 0 | 0/0 | 0 | 0 | 0 | 60115 |
| Create post | 201 | 1839.7 ms | **12** | 4 | 2 | 0 | 0 | 0/0 | 0 | 0 | 0 | 50 |
| Communities hub | 200 | 2247.7 ms | **39** | 15 | 2 | 0 | 0 | 0/0 | 22 | 4 | 0 | 13515 |
| Community page | 200 | 3884.7 ms | **60** | 20 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 119891 |
| Events hub | 200 | 1435.5 ms | **19** | 5 | 2 | 0 | 0 | 0/0 | 12 | 3 | 0 | 9337 |
| Event detail | 200 | 2463.7 ms | **41** | 10 | 6 | 0 | 0 | 0/0 | 0 | 0 | 0 | 84299 |
| RSVP | 200 | 2451.3 ms | **17** | 4 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 113 |
| Profile | 200 | 2131.0 ms | **39** | 7 | 4 | 0 | 0 | 0/0 | 0 | 0 | 0 | 629046 |


## Harness validation

`npm run perf:wire:validate` runs a warm `SELECT 1` through the proxy at 60 ms.
It reports **one** `ReadyForQuery` reply and one latency, which is the smallest
possible true round trip. The proxy charges a reply, not a packet: a single
query split across Parse/Bind/Execute packets is still one wait. The old
harness delayed every TCP chunk, which is why it multiplied a 15-query request
into roughly 60 charges.

## Hypothesis results

| # | Hypothesis | Verdict | Evidence |
| --- | --- | --- | --- |
| H1 | `tenantDb` wraps every query in BEGIN/SET/COMMIT | **False** | Feed had 10 Prisma queries and only 2 transaction statements at every latency; no SET/set_config at all. |
| H2 | New connection/auth per request | **False** | After warm-up, connections/startups/auth were 0 for every journey. The pool is reused. |
| H3 | Nested relation loading issues extra queries | **True** | Feed made 10 Prisma queries for one page, communities 22, profile 17+. `relationLoadStrategy: "join"` is the next fix. |
| H4 | Extended protocol adds wire round trips per query | **True** | Feed: 10 Prisma queries cost 39-40 replies at 60 ms. Raw `SELECT 1` costs 1 reply, while model queries cost about 3-4. |
| H5 | Redis or limiter on reads | **False** | Redis commands were 0 on every read journey. |
| H6 | Sequential layout/auth work and repeated viewer scope | **True** | Auth alone took 5 replies; layout loads session, viewer, trending, official and page data in sequence. |
| H7 | No streaming; TTFB waits for all widgets | **True** | `/pulse` wall time tracks the slowest feed/event/banner read, not the shell. |
| H8 | Audit/counter writes on response path | **Partial** | Writes and detail reads show 4-6 transaction statements, but reads carry no audit write. Follow-up is after-response writes where durability allows. |

The wire unit is the fix target. Ten Prisma calls are not ten waits: they are
39. A loader that uses one simple-protocol statement per dependency is the only
way to reach the 8-round-trip budget without changing visibility.
