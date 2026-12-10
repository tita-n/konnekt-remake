# Architecture

## Shape of the app

```
Browser (PWA)
  ├─ public pages      /, /login, /signup/[slug]/*, /legal/*
  ├─ student shell     /pulse, /p/[id], /compose, /hashtag/[tag], /bookmarks,
  │                     /drafts, /communities, /communities/new, /c/[slug],
  │                     /c/[slug]/settings, /events, /inbox, /profile/*, /settings/*
  ├─ university console /admin/*, /admin/reports, /admin/communities,
  │                     /admin/students/[id]/moderation
  └─ platform console   /platform/*     (PLATFORM_ADMIN)

Next.js App Router (Node runtime on Vercel)
  ├─ Server Components  read through services; no client secrets
  ├─ Server Actions     mutations; re-check auth, tenant, CSRF-by-cookie/session action origin
  ├─ Route Handlers     uploads, private images, data export, dev email outbox, waitlist CSV
  ├─ Services           src/lib/services/*  — all business rules
  └─ Prisma             tenantDb(id) extension + platformDb (restricted)
PostgreSQL (Neon)       migrations, partial indexes, audit trigger
Cloudinary / Resend / Upstash / Turnstile / Sentry
```

The browser never receives a secret. Public IDs and signed URLs are produced after a server-side authorisation check. Client-side validation mirrors Zod schemas for feedback; the server copy is authoritative.

## Request lifecycle

1. **Middleware** generates a CSP nonce, sets the request/response CSP and security headers, and passes `x-nonce` to the app. It does **not** authenticate (sessions need the database; route layouts do that).
2. **Layout/page** calls a guard: `requireSessionUser`, `requireStudent`, `requireUniversityRole([...])`, or `requirePlatformAdmin`. Guards redirect for unauthenticated users, `notFound()` for authenticated-but-unauthorised users (so tenant cross-access is indistinguishable from absence).
3. **Service** performs the operation. Every tenant-owned query goes through `tenantDb(universityId)`. Platform operations are explicit and audited.
4. **Audit** is written for admin/security actions. For critical decisions the audit write is part of the transaction’s success path.
5. **UI** renders with the university accent injected as CSS variables (`--accent`, `--accent-fg`); tinted surfaces derive from `color-mix` per theme. Components consume view models and never query Prisma or reimplement an authorization rule. See `docs/UI-CONVENTIONS.md`.

## Presentation layer

`src/styles/tokens.css` owns the colour, spacing, radius, shadow and font tokens. `accentCssVars()` switches the university accent per subtree and derives a dark-theme button/ink pair that clears WCAG AA. The refined components live under `src/components/ui`, `brand`, `app` and the feature folders; `docs/UI-REFINEMENT.md` maps the screens.

Public share previews are a special boundary: `src/app/p/[id]/page.tsx` calls `getPublicPreview()` for a logged-out visitor. It returns one blurred line only when the post is `PUBLIC`, and generic copy for missing, removed, deleted or narrower-audience posts. The page renders no author, avatar, media, counts or university identity and is `noindex, nofollow`.

## Data tenancy

- `src/lib/db/platform.ts` is the unscoped Prisma client. Only platform-admin APIs, infrastructure, migrations and tests import it; ESLint enforces the boundary.
- `src/lib/db/tenant.ts` returns a proxy with a Prisma extension:
  - `findFirst`/`findMany`/`count`/aggregates: `AND` the tenant filter.
  - `findUnique`: resolve through the raw client with `AND`, so another tenant’s id yields `null`.
  - `update`/`delete`: verify ownership with a raw lookup, then run the unique query; the extension does not weaken Prisma’s unique-input contract.
  - `updateMany`/`deleteMany`: tenant `AND`.
  - `create`/`createMany`: inject `universityId`; reject a conflicting explicit value.
  - `upsert`: reject if the existing unique row belongs to another tenant.
  - Non-tenant models (`university`, `waitlistEntry`) throw at runtime and are absent from the type.
- `withTenantTransaction(id, fn)` runs an interactive transaction on the extended client; extension behaviour inside transactions is covered by integration tests.

Tenant models: `AcademicNode`, `User`, `RoleAssignment`, `VerificationRequest`, `EmailCode`, `Session`, `AuditLog`, `RoleInvite`, `Post`, `PostMedia`, `Comment`, `Reaction`, `Bookmark`, `Repost`, `Hashtag`, `PostHashtag`, `Mention`, `Poll`, `PollOption`, `PollVote`, `Draft`, `Report`, `ModerationAction`, `Strike`, `Block`, `Mute`, `HelpfulMark`. Platform-only: `University`, `WaitlistEntry`.

## Social visibility

A `SocialViewer` is resolved once per request from the session: academic path, department, level, labels and lineage. Posts store `audiencePath` (an ordered `text[]`) and `audienceKind`. A viewer may see only exact prefixes of their own path, plus `PUBLIC`.

1. `visibleAudienceConditions` produces exact-array equality predicates for `PUBLIC` and every visible prefix. Each model's builder (`visiblePostAudienceFilter`, `visibleEventAudienceFilter`, `visibleAnnouncementAudienceFilter`) wraps those branches in a typed where clause. It never uses substring or label matching.
2. Postgres scans `Post_universityId_status_rankAt_id_idx` in ranking order; the audience predicate filters candidates.
3. Every row is rechecked with `canSeePost`, and relationship sets remove blocked/muted authors.
4. A hidden post, comment or profile calls `notFound()`; the response is the same as a missing record.

Post detail deliberately allows `REMOVED` rows for viewers who could see the original audience, so the author and moderators can inspect the removal notice. `DELETED` rows are absent everywhere. Reposts copy the original audience verbatim and can never widen it.

## Communities

Communities reuse the same viewer and tenant boundary but are deliberately outside the academic audience model. A post with `communityId` stores `audienceKind = COMMUNITY` and an empty `audiencePath`; `canSeePost` rejects it, so it cannot appear in an academic feed or hashtag by accident. `canSeePostInCommunity` is the only community read rule and combines the community privacy/status with a batched `CommunityMember` lookup.

- PUBLIC communities expose metadata and content to verified students at the same university. REQUEST exposes metadata but keeps content, resources and members member-only. INVITE_ONLY is member-only and indistinguishable from a nonexistent slug for outsiders.
- The Pulse `All` and `Communities` tabs include posts from joined active communities; academic chips exclude them. Bookmarks and search only surface content the viewer can currently read.
- Roles are OWNER, MODERATOR and MEMBER. Permissions are pure table-driven checks in `src/lib/domain/community.ts`; a database trigger refuses to remove the last active owner.
- Invite tokens are random, stored as SHA-256, expiring and usage-capped. Name normalization and reserved-name checks run before the per-university unique name/slug constraints.
- Resources live in private storage and are served through a short-lived signed URL after a server-side membership check.
- `/admin/communities` is for university admins and moderators: official requests, suspension, reinstatement, archival and creation of official communities. Community-level moderation stays with the community's own staff.

## Moderation

Reports target one post or comment and are unique per reporter/target. The admin console groups pending reports, shows the target and prior activity, and records a decision (`KEEP`, `WARN`, `REMOVE`, `SUSPEND`). A removal updates the target and its comments, resolves the report, writes a `ModerationAction`, and issues an expiring `Strike` in one tenant transaction. Three active strikes set `flaggedForReviewAt`; no automatic ban exists. `ModerationAction` and `AuditLog` are append-only by product and database trigger respectively.

## Offline and the outbox

- `src/app/sw.ts` precaches build assets and `/offline`; navigations and `/api/*` are `NetworkOnly`. Signed-in HTML and API responses are never stored in Cache Storage.
- `src/lib/offline/store.ts` uses one IndexedDB database with `feeds`, `outbox` and `checkins` stores. Feed keys are user ids, so a cached page cannot cross accounts. `clearKonnektClientData` deletes the database, Cache Storage and account-scoped storage on logout, including queued check-ins.
- The composer writes an outbox item when `navigator.onLine` is false, with the original idempotency key and payload. Pulse flushes on mount and on the `online` event; successful items are removed, server errors are marked failed and retried manually.
- The event scanner queues every scan made offline (or after a lost response) with a client-generated `clientScanId`. Reconnect and the manual retry use that same id, so the server treats a replay as a duplicate rather than a second check-in. Failed rows stay visible with their error until they are retried or cleared.
- The UI never shows a published post while offline. It shows a queued confirmation, then a pending count on Pulse until the server accepts the write.

## Identity and verification

```
Signup
  university → method (student email | ID card | vouch)
  student email: 6-digit code hashed per email/purpose/code, 10-minute expiry, attempt limit
       ↓ verified email + password + consent → User (VERIFIED) → onboarding
  ID card: SignupDraft holds image ref + matric → account creation → PENDING
       ↓ reviewer approves → VERIFIED → onboarding
  vouch: draft selects an Official/Reviewer → request → voucher or admin decides
```

Existing accounts use the same pipeline without a draft. Verification requests are capped at 3 per 24 hours. Matric format is validated against the university pattern; approved matric numbers are unique per university by partial index. A decision deletes the image and emails the student (approved, reason, or note).

Status transitions are explicit (`src/lib/domain/status.ts`): `PENDING → VERIFIED | REJECTED`, `VERIFIED → SUSPENDED | ALUMNI`, `SUSPENDED → VERIFIED`, and so on. Illegal jumps throw before touching the database.

## Sessions and CSRF

- `konnekt_session`: 32-byte random token, httpOnly, Secure in production, SameSite=Lax, 30-day TTL. Only its SHA-256 is stored.
- `konnekt_csrf`: readable cookie containing `HMAC(AUTH_SECRET, "csrf:" + sessionToken)`. Route handlers require `x-konnekt-csrf` to equal it and the cookie. Same-origin is also checked for state-changing requests.
- `getSession()` resolves the token, loads the user with roles and university, and touches `lastSeenAt` at most hourly.
- Login, suspension, role removal, password reset and university switch-off revoke sessions. Revocation is a database update, not a cookie trick.

Rate limits use Upstash sliding windows in production, with separate policies per action and identifier/IP. Development and tests use an in-process limiter.

## Media

| Asset | Storage | Access |
| --- | --- | --- |
| ID card | Cloudinary `authenticated` (`konnekt/verification/*`) or `.private-media/` locally | `GET /api/admin/verification/[id]/image` after reviewer/admin check; 120-second signed URL or local bytes; `no-store` |
| Avatar / logo | Cloudinary public or `public/uploads/avatars/` locally | Public URL; re-encoded 512 px WebP, EXIF stripped |

`sharp` decodes and re-encodes every upload. Upload ceilings are 6 MB input / ~900 KB stored. Filenames are random; user input never becomes a path.

## PWA

- `src/app/manifest.ts` describes the installable app (`/pulse`, standalone, icons, shortcuts).
- `src/app/sw.ts` is bundled by `@serwist/next` to `/sw.js` for production only.
  - Precaches build assets and `/offline`.
  - Navigation requests are `NetworkOnly`; the document fallback is `/offline`.
  - `/api/*` is `NetworkOnly`.
  - `skipWaiting: false`; `PwaProvider` watches for a waiting worker and offers a reload.
- `PwaProvider` registers the worker, handles update prompts; `OfflineBanner` reflects connectivity; `InstallPrompt` appears only after a second visit and can be dismissed permanently.
- CSP excludes service-worker/manifest/static paths from nonce middleware and allows `worker-src 'self' blob:`.

## Testing

| Layer | Tool | Scope |
| --- | --- | --- |
| Unit | Vitest | matric, email domains, colour contrast, password strength, CSV parsing, status machines, slugs, production env/fallback/cookie guards, e2e DB guard |
| Integration | Vitest + real Postgres | tenant isolation (reads/writes/upserts), DB constraints, audit immutability, verification decisions, invitations, 1,000-post feed plan |
| E2E | Playwright | signup, onboarding, audience matrix, polls, reports/removal, blocks/mutes, shared-device logout, offline outbox, public-preview privacy, student shell, admin/platform consoles; dedicated database proof |
| Accessibility | axe via Playwright | public pages, student shell/settings, verification queue/detail, feed and composer; serious/critical must be zero |
| Performance | Lighthouse CI + EXPLAIN | production build Performance ≥90, Accessibility ≥95; feed plan in `docs/PERFORMANCE.md` |

CI runs quality + integration, e2e, Lighthouse, production security invariants, dependency audit, performance budget, UI scope, test-floor and secret-scan jobs. The integration database is migrated with `prisma migrate deploy`; the demo and e2e seeds are deterministic and separate. Current counts are 184 unit, 46 integration and 42 Playwright tests. Playwright gets a dedicated `konnekt_e2e` database on `:3101`; CI snapshots the demo users/posts before and after the run and fails on any diff.

## Failure behaviour

- Env validation fails fast at server start in production. During `next build` validation is skipped because runtime secrets are absent by definition.
- `/api/health` returns 503 unless the runtime database is both reachable and contains the migrated `Post`, `Event` and `Announcement` tables. A pooled URL pointed at the wrong Neon branch cannot masquerade as healthy.
- Email delivery failures are logged and surfaced where the flow can continue; verification decisions commit before email is attempted.
- Storage failures abort uploads with a generic message; no partial record is written.
- Database errors on decisions surface as “Could not save that decision” and never as success.
- Missing Upstash/Cloudinary in development degrade to in-memory/local implementations; production validation prevents that.

## Phase 3 — Events and official announcements

Phase 3 adds two verticals on top of the Phase 1 audience primitive and Phase 2
communities:

- **Events** (`src/lib/domain/events.ts`, `event-ticket.ts`, `event-time.ts`,
  `src/lib/services/events.ts`, `src/components/events/**`). An event carries
  the same academic audience prefix as a post, or is community-scoped. A user,
  community or official account may organise. RSVPs, a capacity counter,
  ordered waitlist, hashed QR tickets and idempotent check-ins live in their own
  tables. Every read goes through `canSeeEvent`; every mutation through
  `eventPermissions`.
- **Official channel** (`src/lib/domain/announcements.ts`, `official.ts`,
  `src/lib/services/announcements.ts`, `official.ts`,
  `src/components/official/**`). Official accounts are university-managed,
  verified voices with their own staff table. They publish announcements (never
  ordinary posts) with academic audiences, optional PDFs, critical flags and
  scheduling. Acknowledgements are per-student and drive both the critical and
  normal banners.

`src/lib/services/event-admin.ts` adds campus places and the event moderation
queue. `/api/cron/announcements` is the only infrastructure entry point; it
enumerates universities and enters tenant scope for each, because cron has no
logged-in tenant. It is secret-gated with a constant-time comparison, fails
closed when the secret is unset in production, is rate limited per caller and
uses a conditional per-row claim. Scheduled announcements also publish lazily
when a student reads the feed, so a missed cron run cannot hide a notice
indefinitely.

Camera check-in uses the native `BarcodeDetector` where it exists. Safari and
other browsers without it load `qr/decode.js` dynamically only when the camera
starts on `/events/[id]/scan`; the bundled decoder is about 17 KB gzipped
(measured with esbuild, minified, browser ESM) and has no production
dependency at runtime beyond the dynamically imported chunk. Typing the ticket
code and name search remain available on every browser and when camera
permission is denied. No camera stream is uploaded, recorded or cached.

The public share routes (`/e/[id]` and its OG image) deliberately bypass the
session and query `platformDb` for a narrow preview gated by PUBLIC + explicit
share + scheduled status. They never reveal attendees, counts, descriptions or
organiser identity. `src/components/pulse/event-modules.tsx` places at most one
critical banner, one official banner, one live rail and one upcoming card above
the Pulse feed.

## Real-user performance monitoring

`src/components/app/rum-reporter.tsx` samples about 25% of sessions using the
browser Performance APIs. It records TTFB, FCP, LCP, INP, CLS and
tap-to-visible timings for post, comment, reaction, RSVP and tab navigation.
The payload contains a route *template* (`/c/[slug]`, never a slug), connection
class, app build id, an optional cold-start hint and the metric value. It is
sent with `sendBeacon` on page hide or visibility change, at most once per 60
seconds, and is inert in Data saver mode, offline or when the browser lacks the
APIs.

`POST /api/performance` validates a strict schema, drops any unknown field,
rate-limits by hashed IP, never logs a payload and adds counts to per-instance
in-memory histogram buckets. At most once a minute those buckets are flushed
into `PerformanceAggregate`, one row per route template, metric, hour,
connection class and Vercel region. Rows older than 30 days are deleted during
a flush. No raw event is stored.

`/platform/performance` is platform-admin only and reads those aggregates into
p50/p75/p95 for 24 hours or 7 days, split by connection class and colour-coded
against Core Web Vitals thresholds. The CSV export uses the same query. The
performance page is deliberately outside any university tenant scope.

## Audience targeting

`src/lib/domain/audience.ts` owns the audience type, kind derivation, labels, `canSeeAudience` and the per-model audience filters. `src/lib/domain/audience-permissions.ts` decides who may choose which scope and level set per surface. `src/lib/services/audience.ts` wraps that decision for the server, audits denials and estimates reach; `src/lib/services/officers.ts` owns scoped officer lifecycle. The post, event and announcement composers feed `audiencePath` plus `audienceLevels` to the same services, and `/admin/officers` is the only place assignments are made.

## Phase 4 — people and messaging

**Follow graph.** `Follow` is a unique `(followerId, followedId)` pair inside
one university, with denormalized `User.followerCount` / `followingCount`.
`createMany({ skipDuplicates: true })` / `deleteMany` arbitrate concurrency, so
only the statement that changed a row adjusts counters. Blocks remove follows
both ways. `FollowDismissal` remembers “Not interested”; `User.discoverable`
controls discovery and search. The Pulse Following chip intersects the viewer's
follow set with the existing audience predicate.

**Conversations.** `Conversation` (DM or GROUP), `ConversationMember` (role +
state), `Message`, `MessageHide`, `MessageReaction` and `MessageReport` are
tenant models. A DM has a sorted `dmKey` unique per university. `lastSeq` on the
conversation is the sequence arbiter: a send claims the next value with
`updateMany({ lastSeq: { increment: 1 } })` and reads it in the same
transaction, so concurrent senders never share a seq. `clientMessageId` is
unique per sender and conversation, so an outbox replay returns the original.

**Authorization.** Every endpoint funnels through one membership lookup. Only a
member whose row is `ACTIVE` reads a conversation. Non-members, removed members,
blocked pairs, another university's users and nonexistent ids all throw the
same `not_available` 404. Group permissions are a pure role table; a database
trigger refuses to remove the last active owner. Group additions are direct
only when a follow exists either way, otherwise the member starts `INVITED`.

**Privacy.** A first-contact DM is `REQUESTED` at the recipient until accepted;
read state is not recorded before that. `whoCanMessage` is EVERYONE,
FOLLOWING or NOBODY. Blocks are symmetric and hide an existing DM from both
inboxes without deleting it, so removing the block restores it.

**Media.** Message images use the existing private-image adapter (authenticated
Cloudinary or the local private folder) and are served only by
`/api/messages/[id]/media` after a membership check, as a 120-second signed URL
or local bytes. Group photos use the same path.

**Realtime.** `src/lib/realtime` defines one gateway interface with two
implementations. Ably publishes a five-field pointer to each active
recipient's `inbox:<userId>` channel; polling treats publishes as no-ops. The
send route schedules fan-out in Next's `after()` so transport failure cannot
fail a committed message, and a three-strike, 30-second breaker demotes to
polling. Browsers never receive the Ably root key: `/api/realtime/token` mints
a 15-minute token (the ceiling is one hour) whose only capability is
`subscribe` on that user's channel. The gateway is connected only while `/inbox`
or a thread is open; after 60 seconds hidden or idle the client closes it and
reconnects on the next interaction. `?afterSeq=` fills any gap from the client's
stored seq, and `clientMessageId` replaces an optimistic row on replay.
`/api/inbox/sync` returns both inboxes plus a version ETag and 304s unchanged
polls; it is the delivery contract, so `REALTIME_MODE=polling` is a complete
deployment. See `docs/REALTIME.md`. Pulse's New posts check is an ETag/304 poll,
not a gateway subscription; feed viewers never hold Ably connections.

**Client cache and outbox.** Inbox snapshots and the last loaded page of each
conversation live in the existing account-scoped IndexedDB client cache, keyed
by user, university, resource and scope version. A send is written to the
per-account message outbox first, rendered optimistically, then replayed with
its outbox id as `clientMessageId`; the server's unique constraint makes a
replay idempotent. 4xx marks the queued row failed and keeps the text on the
phone; network/5xx leaves it pending for the next foreground or online event.
Logout deletes the database, so one student's cached chats cannot reach the
next. The page itself is server-rendered from the same membership-checked
service, never from cached data on a cold authenticated visit.

**Screens.** `/inbox` has Chats and Requests tabs, an inline accept/decline/
block flow and a new-message/group picker. `/inbox/[id]` is the thread:
paginated newest-first API, load-earlier, 5s foreground refresh, five-field
realtime pointer, reactions, reply, edit within the hour, delete-for-me and
delete-for-everyone, image upload, in-conversation search and a report sheet
that sends only the reported message ids. `/inbox/[id]/info` holds mute, pin,
archive, group rename/photo, member add/remove/admin/transfer/leave and the DM
block action. Groups over ten members pace each sender at one message every two
seconds, and group headers expose no other member's read cursor. Settings →
Privacy exposes `whoCanMessage`.

**Not end-to-end encrypted.** Messages are stored server-side so members can read
them on any device and private images can be authorised. This is stated in the
privacy policy. Moderators have no general conversation access: a message report
opens only the reported messages plus up to ten messages of context before and
after. The university console's **Message reports** queue is separate from post
reports and can only keep or remove the reported messages.

**Export.** `/api/account/export` adds the caller's authored messages,
conversation memberships and filed message reports. It never includes another
member's messages. Account deletion keeps the 30-day `DELETED_PENDING` record,
but erases the caller's authored message bodies and media immediately, leaving
the tombstone other members already see. Once `purgeAfter` passes,
`src/lib/services/account-purge.ts` erases the remaining identifying fields and
auth artefacts; a daily staging workflow calls the secret-protected cron route,
and sign-in runs the same purge lazily. The row itself stays as a tombstone
because posts and moderation history reference it.

**Event shares.** A share is a normal `Post` with a nullable `sharedEventId`, so
it inherits post limits, moderation, reports and audience rules instead of a
parallel object. A partial unique index allows one share per user, event and
audience kind. Serialization builds a viewer-checked `eventCard` with the
viewer's RSVP and falls back to an unavailable card with no event fields, so a
narrower event cannot leak through the feed, hashtag pages, previews or a cached
payload. A shared-by count is a count of live share posts.

## Notifications (Phase 5)

**Outbox, not fan-out in the request.** Every producer writes one
`NotificationOutbox` row in the same transaction as the business write (or
immediately after it for non-critical items). The row names the kind, the actor
and an explicit recipient list; it never stores message or post text. A
dispatcher claims a row with a conditional `updateMany` (`PENDING` →
`PROCESSING`), so concurrent scheduler runs deliver exactly once. Small
recipient sets are also dispatched in `after()` so the producer's own request
picks them up without waiting for the five-minute scheduler.

**Two storage classes.** Personal items (mentions, replies, follows, messages,
event reminders/changes, community decisions, moderation) get one
`Notification` row per recipient, expire after 30 days, and are capped at 200
unread rows. Announcements and audience posts are never written per recipient:
announcements are computed from the published row and a per-user
`NotificationCursor`; audience posts use one `AudiencePostCounter` per scope
(`level:<n>` or `dept:<id>`) plus the viewer's cursor and a bounded count.

**Send-time and open-time authorization.** The dispatcher re-loads the
recipient (`VERIFIED`/`ALUMNI`, same tenant), checks blocks and mutes, and
re-checks the target: an active post the recipient can still see, an active
conversation membership, a live RSVP for a scheduled event, a community the
recipient can still read. The center repeats the check at read time, so a block
or a removal after delivery hides the row.

**Push.** Standard Web Push with VAPID (`web-push`), no vendor. A
`PushSubscription` stores an endpoint hash plus AES-GCM-encrypted keys, at most
five per account. Payloads contain a type, a short title, a target id and a
collapse tag; a preview is loaded at send time only when the recipient enabled
it. The service worker is the only place that turns a push into a notification;
it never caches private data, and the click handler accepts rooted same-origin
paths only.

**Caps and quiet hours.** Standard pushes are capped at 8 per user per day,
direct messages at 30, moderation/critical items are exempt. Quiet hours are
evaluated in the recipient's university timezone; messages, replies and
moderation ignore them. Audience pushes are opt-in per scope and at most one
per scope every 30 minutes.

**Scheduling.** Vercel Hobby cron is daily, so a GitHub Actions schedule calls
`POST /api/cron/notifications` every five minutes with a constant-time bearer
secret. It runs due event reminders, the dispatcher, audience aggregates and
retention, per university, in bounded batches.
