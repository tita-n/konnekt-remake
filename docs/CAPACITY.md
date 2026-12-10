# Capacity model (November 2026)

Design target: 5,000 registered students, ~60% monthly active, on mid-range
Android in Lagos. This document is deliberately pessimistic: it exists to show
where the free tiers stop, not to claim they hold.

## Vendor limits (verified 27 November 2026)

| Vendor | Free allowance | Source |
| --- | --- | --- |
| Vercel Hobby | 1,000,000 function invocations, 4 Active CPU hours, 360 GB-hrs provisioned memory per month; **non-commercial use only** | https://vercel.com/docs/plans/hobby , https://vercel.com/docs/functions/usage-and-pricing |
| Neon Free | 100 CU-hours per project per month, 1 GB storage (writes blocked above), 5 GB egress, autoscaling to 2 CU, scale-to-zero after 5 min, compute suspended for the rest of the month at the CU-hour limit | https://neon.com/docs/introduction/plans , https://neon.com/pricing |
| Upstash Redis Free | 500K commands per month (FAQ also states 10,000 requests/day), 250 MB, 10 GB bandwidth | https://upstash.com/docs/redis/overall/billing |
| Cloudinary Free | 25 credits/month; 1 credit = 1,000 transformations **or** 1 GB storage **or** 1 GB image bandwidth | https://cloudinary.com/documentation/billing_and_plans |
| Resend Free | 100 emails/day | https://resend.com/pricing |
| Ably Free | 500 MAU, 6M messages/month, 500 msg/s, 250K messages/hour, 500 concurrent connections, 500 concurrent channels, 64 KiB message; over the monthly message cap throttled to 1,600/hour until the next month; connections/channels above the cap rejected | https://ably.com/docs/platform/pricing/free , https://ably.com/docs/platform/pricing/limits (verified 6 December 2026) |

## Assumptions

- One **active student-day** = 20 function invocations (the design band is
  15–25, before the caching work lands). 30 days/month.
- Average Active CPU per invocation: 120 ms (warm, simple read). A cold Neon
  wake adds ~300 ms.
- Neon compute: 0.25 CU, awake 10 hours a day with traffic spread; scale-to-zero
  keeps idle periods free, but any request keeps it awake for another 5 minutes.
- Upstash: 6 commands per active student-day (auth, verification, writes only;
  reads never rate-limit).
- Cloudinary: 15 delivered images per active student-day at ~120 KB each.
- Resend: 0.5 emails per registered student per month.

## Monthly usage at 500 / 2,000 / 5,000 registered users (60% active)

| Resource | 500 | 2,000 | 5,000 |
| --- | --- | --- | --- |
| Active students | 300 | 1,200 | 3,000 |
| Vercel invocations | 180K | 720K | **1.8M** |
| Vercel Active CPU (hours) | 6.0 | 24 | **60** |
| Neon CU-hours (0.25 CU × 10 h/day) | 75 | 75 | 75–120 (traffic keeps it awake longer) |
| Upstash commands | 54K | 216K | **540K** |
| Cloudinary bandwidth (GB) | 16.2 | 64.8 | **162** |
| Resend emails/month | 250 | 1,000 | 2,500 (≈83/day) |

Bold = over the free allowance.

## Realtime invocation math (Phase 4)

Push is pointer-only and one message per recipient. At 3,000 monthly active
students, assume 20 sent messages per active student per month and 2 recipients
each: 120,000 published pointers/month. Each recipient connection is also a
connection, but 3,000 registered students do not connect simultaneously; the
500 concurrent-connection cap binds only if more than ~17% of all registered
students are online at once.

Polling is the safety net, not the plan. A foreground inbox poll every 30s for
60 active minutes a day is 120 requests per active student-day, i.e.
**10.8M Vercel invocations/month at 3,000 active students** — more than ten
times the Hobby allowance, before any other request. Even a 5-minute cadence is
900K, close to the whole budget. Consequences:

1. **Ably push is required at the 5,000-student target.** The 500 MAU cap binds
   first, at roughly 830 registered students (at 60% active), not the message
   count. The paid entry step is Pro at $29/month for 1,000 MAU.
2. **Polling must be adaptive and hidden-tab-aware.** No background polling, no
   fixed 4s inbox poll (the shipped cadence is 30s/5s only while visible), and a
   304 costs a Vercel invocation the same as a 200.
3. If Ably is unavailable for a long period, the system degrades to polling and
   will exhaust Vercel Hobby invocations before it exhausts Neon.

Bold = over the free allowance.

## Feed new-post poll math (7 December 2026)

The Pulse **New posts** check is deliberately not on the gateway. It is an
authenticated ETag/304 request, so a 304 still costs one Vercel invocation. It
runs at a 45-second base cadence only while the feed is visible and focused,
stops in Data saver and offline, and backs off to five minutes after failures.
The feed never holds an Ably connection and never receives per-post fan-out.

Assumptions at 3,000 monthly active students: half open Pulse on a given day
(1,500 feed viewers), and a viewer keeps the feed visible for 5, 10 or 20
minutes. At 45 seconds that is 6.7, 13.3 or 26.7 checks per viewer-day; at 60
seconds it is 5, 10 or 20.

| Feed viewers/day | Visible minutes | Checks/day at 45s | Vercel invocations/month | Share of 1M Hobby |
| --- | --- | --- | --- | --- |
| 1,500 | 5 | 10,000 | 300,000 | 30% |
| 1,500 | 10 | 20,000 | 600,000 | 60% |
| 1,500 | 20 | 40,000 | 1,200,000 | **over** |
| 3,000 | 5 | 20,000 | 600,000 | 60% |

At a 60-second cadence the same bands are roughly 20–25% lower (225,000 /
450,000 / 900,000 / 450,000). Adaptive backoff applies only to failures; a
successful 304 returns to 45 seconds, so it does not restrain this estimate.
The poll therefore fits only while average visible feed time stays near five
minutes per viewer-day. At ten minutes it already consumes over half the Hobby
allowance before any other request; that is why the feed must not use the
gateway and why the check stops when the tab is hidden.

## Message moderation and export

At 5,000 students and 20 messages/student/month there are ~100K messages/month.
Even an aggressive 0.5% report rate is ~500 reports/month, so the queue read is
not a capacity driver. The cost that matters is context: each report detail
reads at most 21 rows by `(conversationId, seq)` and never scans the
conversation. Removing a report touches only its reported ids plus one
`ModerationAction` per message; both are primary-key writes.

Exports are capped at 5,000 authored messages, 200 memberships and 500 filed
reports per file, with three exports per user per day. A full export is served
as one JSON response; at the cap it is a few megabytes, not a database problem.
Deletion erases authored message content immediately. The 30-day deletion state
is not automatically purged in Phase 4; until a purge worker exists,
deleted-pending profile rows accumulate and must be handled before a large
alumni cohort requests deletion.

## What breaks first

1. **The Vercel Hobby commercial-use rule — immediately at launch.** A real
   student network taking money, ads or sponsorship is commercial and must be
   on Pro ($20/month). This is a terms limit, not a traffic limit.
2. **Vercel invocations at roughly 1,700 monthly active students** (1M ÷ 20 ÷ 30).
   Caching and batching can push this toward 2,500–3,000 but not to 5,000.
3. **Cloudinary bandwidth at roughly 450 monthly active students** at 15
   delivered images/day. Reducing delivered bytes (named widths, `f_auto`,
   browser caching, fewer images per screen) is the only lever; cached CDN hits
   still count as delivered bandwidth.
4. **Neon CU-hours at roughly 2,000–2,800 students** once traffic keeps the
   0.25 CU compute awake most of the day. 100 CU-hours is only 400 hours of a
   0.25 CU compute.
5. **Upstash commands at roughly 2,700 active students** at 6 commands/day, and
   sooner if the limiter is applied to ordinary reads (it must not be).
6. **Resend** is comfortable until roughly 6,000 registered students; bursts
   (a verification campaign) can still hit 100/day.

**Honest conclusion: the free tiers cannot hold 5,000 students.** Vercel Pro is
required for the terms alone; Neon Launch and Cloudinary Plus are required well
before 5,000.

## Upgrade triggers

| Trigger | Action | Current price |
| --- | --- | --- |
| Public launch | Vercel Pro (1 seat) | $20/month including $20 usage credit |
| Neon CU-hours > 70 in a month, or p95 connect latency > 300 ms | Neon Launch | $0.106/CU-hour |
| Upstash commands > 400K/month | Upstash Pay-as-you-go | $0.20 per 100K commands |
| Cloudinary bandwidth > 20 GB/month | Cloudinary Plus | see Cloudinary pricing |
| Resend > 80 emails/day for 3 days | Resend Pro | see Resend pricing |

## Degradation ladder

The app must never become a total outage because a quota ran out.

| Exhausted quota | Behaviour |
| --- | --- |
| Upstash | Auth, verification and upload **fail closed**; ordinary writes fall back to stricter in-process limits; reads continue (they never call Redis). |
| Neon CU-hours | Compute suspends until the billing period. The shell and cached static assets still render; every data request returns a clear 503 from `/api/health`-style handling. No writes are accepted. |
| Vercel invocations / Active CPU | The platform pauses functions. Nothing in-app can degrade this; it must be upgraded or traffic capped. |
| Cloudinary | Images fall back to alt text and reserved aspect boxes; posts, text and navigation keep working. Uploads return a clear error. |
| Resend | Emails stop; in-app notices and the login page explain that email is unavailable. Sessions and reads are unaffected. |

## Where to monitor

- Vercel: Project → Observability → Usage (Functions, Active CPU) and the
  billing page.
- Neon: Console → Project → Usage (CU-hours, storage, egress).
- Upstash: Database → Usage (commands, bandwidth).
- Cloudinary: Console → Settings → Usage (credits by transformation, storage,
  bandwidth).
- Resend: Dashboard → Usage (emails sent).

## Open work that changes this model

- Query-count reduction and shared feed caching (PR4) lower invocations and
  Active CPU; re-measure before choosing the paid tier.
- Named image widths and `f_auto` are in place; the delivered-bandwidth estimate
  still assumes 120 KB per image and needs a real measurement from staging.

## Local measured capacity (29 November 2026)

The model above is an estimate. As a sanity check, one production build was run
on this VPS (`next start`, one Node process, local PostgreSQL, no injected
latency) and `/api/feed?filter=all` was held at 20 concurrent requests for 20
seconds:

| Metric | Measured |
| --- | --- |
| Requests | 1,585 |
| Throughput | **79 req/s** |
| Errors | 0 |
| p50 | 241.6 ms |
| p95 | 348.6 ms |
| p99 | 615.2 ms |

This is a **single-process local measurement**, not a Vercel/Neon capacity
claim. It says the application can sustain roughly 79 feed reads/second on this
machine before queueing dominates; it does not include the 91 ms Atlantic RTT
or cold starts that staging showed. The monthly free-tier breakpoints in the
model above are still the planning numbers.

## Per-request wire cost (1 December 2026)

The ledger measures 18-21 Postgres replies for a warm Pulse or events request,
19-22 for post detail and ~40 for Communities at 60 ms. That is the new planning
unit: at 3,000 active students and ~20 requests/day, 20 replies/request is
60,000 replies/day, not 60,000 requests. The capacity breakpoints in the model
above are unchanged; this section records the cost that must be reduced before
raising them.

## Notifications (Phase 5)

The dispatcher is the only new scheduled consumer. It runs every five minutes
(288 runs/day, ~8,640/month) and each run is one Vercel invocation plus one
Neon wake; it processes up to 50 outbox rows per university. At 300 / 1,000 /
5,000 registered users (60% active) the outbox volume depends on activity, not
headcount:

| Event | Rate assumption | Rows/month at 1,000 users |
| --- | --- | --- |
| Replies/mentions | 2% of 20 posts and 40 comments per active student | ~1,440 |
| Follows | 2 per active student/month | ~2,400 |
| Direct messages | 20 per active student/month, one outbox row per message | ~24,000 |
| Event reminders | 4 events/student/month, 2 reminders | ~4,800 |
| Community/moderation | rare | < 500 |
| **Total outbox rows** | | **~33,000/month** |

Each row is a small JSON payload (ids only) and is deleted seven days after
processing. Per-recipient `Notification` rows exist only for personal items:
roughly 30,000/month at 1,000 users (messages dominate), each a few hundred
bytes, retained 30 days, capped at 200 unread per user. That is tens of
megabytes, well inside Neon Free's 1 GB.

**Push sends.** Push is opt-in. Assume 25% of active students install and
enable it: 75 / 300 / 750 devices at 300 / 1,000 / 5,000 users (60% active).
At the 8/day standard cap, the ceiling is 600 / 2,400 / 6,000 standard pushes
per day, plus at most 30 direct messages per user per day. In practice the caps
bind well before the push service, and aggregate pushes are at most two scopes
× 48 half-hours per user per day (opt-in, off by default).

**Storage growth.** `PushBudget` keeps one row per user/day/lane (two lanes),
pruned only by account deletion; at 5,000 users that is ~10,000 small rows per
day, so the scheduler's retention deletes delivery counters after 90 days.
`AudiencePostCounter` is one row per scope (tens per university), not per user.

**Vercel.** The dispatcher's 8,640 monthly invocations are negligible next to
the feed-poll model. It replaces any per-post fan-out: no producer request
does work proportional to its audience.
