# Decisions

Short records of choices made while building that were not fixed by the product
brief. Format: what we chose, why, and what it costs us.

## Phase 2 communities

### Counters move only when a membership row changes

`memberCount` is updated in the same transaction as the membership write, and
the increment/decrement is skipped when the conditional write affected zero
rows. This makes duplicate joins, racing joins and repeated leaves idempotent
without a lock. Cost: the count can still drift if a row is edited outside the
service layer, so membership writes must stay in `communities.ts`.

### Invite acceptance claims a use optimistically

Accepting an invite issues a conditional `updateMany` on
`{ status: ACTIVE, uses: <observed> }`. A loser of the race gets 410 rather than
overrunning `maxUses`. Cost: a user can see "invite expired" when it was in fact
just exhausted, which is the honest outcome anyway.

### Community slugs are stable

The slug is derived from the name once and only regenerated when the normalised
name changes. Changing the description, privacy or icon leaves the URL alone.
Cost: renaming still breaks old links; redirects are out of scope for Phase 2.

### Tenant extension expands compound unique keys

`tenantDb` rewrites `findUnique`/`upsert` keys such as `universityId_tag` to the
matching `where` clauses instead of requiring every caller to hand-build them.
Cost: the extension has a small list of known compound keys to maintain.

### Hashtag search uses the post visibility predicate

Tag counts are filtered by `visiblePostsWhere` plus readable community ids, so
a tag that only exists inside an invite-only community is invisible to
outsiders rather than merely unclickable.

### Signed resource links use Cloudinary private downloads

`cloudinary.url` accepts `expires_at` but does not enforce it. We switched to
`private_download_url`, which produces an authenticated, attachment-only URL
whose expiry is part of the signature. Cost: links cannot be hot-linked in an
`<img>` tag; they are download links by design.

### e2e runs need a reset database

Community creation is capped at three per day per user, enforced in the
database. `npm run e2e:db:reset` is required between local runs; the previous
`prepare` script only migrated and left earlier rows in place. CI already starts
from an empty database, so the floor is unchanged.

### Admin console shows human labels

Privacy and category are rendered through the same label maps as the student
UI, not raw enum values.

### Accessibility fixes belong in the components

The icon-only create link and icon file input got explicit labels, and `cn()`
now registers the custom type scale with `tailwind-merge` so colour utilities
are no longer dropped on small buttons. The Danger zone heading uses the normal
foreground colour on the soft danger surface to reach 4.5:1.

### Small doc edit

The only documentation change requested for this audit was to record the gap
check itself. It was asked for by the project owner in the task brief; no
existing document was rewritten, and no third party requested an edit.

### E2E Postgres must bind to loopback

`playwright.config.ts`/the e2e database script published port 55433 on
`0.0.0.0`. Locally it was overridden to `127.0.0.1:55433` so the database is not
reachable from the network. Follow-up: the script default should do this too.

## Open Dependabot pull requests (reviewed, not merged)

- #3 `github-actions` group — patch/minor action bumps; safe, but CI-only.
- #4 `production-deps` group — minor version bumps; needs a build + e2e run.
- #5 `development-deps` group — minor bumps; low risk.
- #6 `@types/node` 26.6.6 — types only, no runtime effect.
- #7 `lucide-react` 1.75.0 — icon package; MAJOR version jump, needs a visual
  pass because icon names/shapes can change.
- #8 `typescript` 7.0.2 — MAJOR compiler change; do not merge without a full
  typecheck of the repo and the Next.js plugin.

None were merged in this branch: the audit should not also move the toolchain.

## Phase 3 — Events and the Official Channel

### Two schema additions beyond the brief

- `Community.allowMemberEvents` is the server-side switch behind the requirement
  that a community may (or may not) let ordinary members create events. Without
  it the setting would have been UI-only.
- `Event.materialChanges` is an append-only JSON log of time and venue edits.
  The brief requires an “Updated” state that tells attendees what changed; a
  single timestamp cannot do that without a second table.
- `University.timezone`, `User.showEventAttendance` and the Phase 3 enums/models
  are additive. All migrations are forward-only and were applied with
  `prisma migrate diff` because `migrate dev` cannot create a shadow database in
  this sandbox.

### Visibility stays in the domain layer

`canSeeEvent`, `audienceIsOnViewerPath`, `organizerAudienceIsValid`,
`canSeeAnnouncement` and `eventPermissions` are pure functions. Feeds, detail
pages, share cards, .ics files, attendee lists and mutations all call them, so a
hidden event and a missing event produce the same 404 and the same generic share
card.

### Tickets are hashes, not codes

The database stores only `SHA-256(code)`; the raw 128-bit code is returned once
when a ticket is generated and is never recoverable from the server. A partial
unique index (`EventTicket_one_active_per_user`) allows history but exactly one
active code per student per event. Regenerating revokes the previous code.

### Capacity and waitlist are conditional updates

`Event.goingCount` is the counter and the conditional `updateMany` is the lock:
a going slot is claimed only when `goingCount < capacity`. Cancellation promotes
the oldest waiter with another conditional claim. The pure `goingOutcome` helper
mirrors the decision for unit tests. This avoids serializable-transaction
retries while remaining correct under concurrent RSVPs (integration test).

### Check-in is idempotent per device action

Every scan carries a client-generated `clientScanId`; `EventCheckIn` is unique
on `(eventId, clientScanId)` and on `(eventId, userId)`. A retry returns
`duplicate: true` instead of double-counting. The counter is incremented in the
same transaction as the insert.

### Scheduled announcements use per-row claims

The cron route and the lazy read-time publisher both call
`publishDueAnnouncements`, which claims each row with
`updateMany({ id, status: "SCHEDULED", publishAt: { lte: now } })`. Only one
caller can flip a row, so double firing is harmless. The cron secret is compared
in constant time and fails closed in production.

### Official accounts are separate from communities

Official accounts have their own staff table and posting rights. They may author
announcements and events, never ordinary posts. Critical rights are a per-staff
flag; university admins implicitly hold them. Staff and critical rights are
re-read on every write, never trusted from a JWT or the client.

### Phase 3 UI adds one dependency

`react-qr-code` renders the ticket QR locally; no ticket code or student data is
sent to a third party to render it. It is the only Phase 3 runtime dependency.

### Event and announcement audiences are built from the viewer’s real path

The composer derives university / college / faculty / department / level
audiences from `studentPath` and `lineage`, not from client-supplied labels. The
server re-validates the chosen prefix, so a crafted request cannot target a
different department.

### Public share cards are generic unless explicitly shared

A PUBLIC event still needs `allowOutsideSharing`. Both the HTML preview and the
OG image return a generic “something’s happening” card otherwise, with no title,
venue, counts or organiser identity.

### Official work is attributed to the account, not the staff member

Events and announcements are shown under the official account or community name.
Serializers never include the creating/posting user, even for admin lists, so a
staff member's name cannot leak through an API payload. The staff identity stays
server-side for permission checks and the audit trail.

## Stabilization follow-up (November 2026)

### Content limits are generous, tiered and staff-aware

Normal posting is 20 per hour and 100 per day; comments are 10 per minute,
120 per hour and 500 per day; reposts are 60 per hour. Accounts under 24 hours
keep a stricter 5 posts per hour and 20 per day. University staff and official
staff get 3x these budgets; platform admins are exempt from content limits but
not authentication limits. `RATE_LIMIT_MULTIPLIER` (1–10) can raise every
content budget for a staging beta, but defaults to 1 and is validated.

Minute windows stay in the per-instance memory bucket so ordinary typing and
reactions do not spend Redis commands. Hourly and daily windows use Redis. A
429 carries `Retry-After` and a message with the wait, and the composer/outbox
keep the draft. Exact duplicate text within ten minutes is rejected, and phone
numbers, emails and repeated links are flagged for review rather than blocked.

### Administrative actions follow a strict rank

PLATFORM_ADMIN > UNIVERSITY_ADMIN > MODERATOR/REVIEWER/OFFICIAL > STUDENT. An
actor may change another account only when their highest role is strictly
higher and the target is in their scope; nobody can change themselves. Platform
admins can be suspended or demoted only by another platform admin. A database
trigger with an advisory transaction lock refuses removal, demotion or
suspension of the last active platform admin, including concurrent attempts.
The platform console checks the platform role, not student membership, so a
university-level suspension cannot lock a platform admin out of `/platform`.

Suspensions record a reason, optional end date and actor in the audit log. A
suspended student sees the reason and date, can appeal (an audited case visible
on the student's admin page), export their data and sign out. The appeal
endpoint is rate-limited once per day.

## Audience scope and levels (December 2026)

### An audience is a scope node plus an optional level set

`audiencePath` is now a pure node path; a level is never a path segment. `audienceLevels` is an empty (all levels) or sorted set of class years, and it is evaluated against the viewer's level at read time. The old `LEVEL` preset is stored as the department path plus that level, so a promotion closes old targets without rewriting rows. Any combination other than the four everyday presets stores `CUSTOM`, while legacy kinds stay on legacy rows.

### One shared rule for posts, events and announcements

`canSeeAudience` in `src/lib/domain/audience.ts` is the only in-memory read rule. Each model gets a typed where builder built from the same academic branches (`visiblePostAudienceFilter`, `visibleEventAudienceFilter`, `visibleAnnouncementAudienceFilter`), so an invalid column is a compile error. Feed queries put the level predicate in the same clause as the path so the ranking index still starts the scan; the per-row recheck remains the second line of defence. The exact-vs-legacy differential suite pins the prior visible set for every viewer and audience.

### Officers are scoped, reasoned and audited

`OFFICER` sits at rank 30, the same tier as moderator/reviewer/official, and stores its one academic node in `RoleAssignment.scopeNodeId`. University admins of that university and platform admins may assign or remove one, with a 3–300 character reason and an audit event; removal revokes the target's sessions. An officer may target their node or any descendant at any level in it, never the whole university.

### Official staff get advanced events and announcements, never posts

Official staff may target any node in their university for events and announcements they author. They never gain wider post audiences; the server enforces this by surface, not by which UI they open.

### Advanced targeting has its own budget

Broad officer/staff targeted posts draw from a separate 10-per-day `advancedAudiencePost` budget. Student posting budgets are unchanged.

### Forged requests fail before writes

Every composer and API parses the scope and levels and calls `audienceTargeting` before any write. A student request for an advanced audience receives 403 with an `audience.violation` audit row and no post, event or announcement side effect.

### Audience filters are built per model

The shared audience decision returns only the academic OR branches. Each model
gets its own typed builder: Post and Event add `communityId: null`; Announcement,
which has no such column, does not. Using the wrong builder is a compile error
instead of a runtime Prisma rejection. Every announcement loader (feed, banners,
detail, acknowledgement) and the event and post loaders are covered by
integration tests, so a model mismatch fails before e2e.

## Phase 4 — people (December 2026)

### Follows are one-way, tenant-local and counter-atomic

`Follow` is a unique `(followerId, followedId)` pair inside one university. The
toggle uses `createMany({ skipDuplicates: true })` / `deleteMany`, so concurrent
requests cannot double-count: only the statement that actually changed a row
adjusts `User.followerCount` and `User.followingCount`, in the same transaction.
A block removes follows in both directions and adjusts both counters.

### Discovery has its own privacy switch

`User.discoverable` (default true) is the setting that removes a student from
people discovery and people search. Blocked, dismissed, suspended, deleted and
otherwise inactive accounts are excluded at the query boundary as well; a chip
can only narrow that base set. Interests and shared-community chips state a
factual shared count, never a fabricated statistic.

### The Following chip is a filter, not a grant

The Pulse Following chip intersects the viewer's follow list with the existing
audience predicate and the joined-community branch. Following a student can
never reveal a post published to a narrower academic audience.

## Phase 4 — messaging (December 2026)

### One membership lookup is the only door

Every conversation endpoint resolves an ACTIVE `ConversationMember` first.
Non-members, removed/left members, blocked DM pairs, other universities and
nonexistent ids all throw the same `not_available` 404 before any message or
media work. Block checks run inside that lookup, and the inbox filters the same
pair out of both sides without deleting the conversation.

### `lastSeq` is claimed with updateMany plus a read

The tenant client verifies single-row `update`/`delete` ownership on the
unscoped client, which cannot see a row created inside the same interactive
transaction. The sequence claim therefore uses
`updateMany({ lastSeq: { increment: 1 } })` followed by a same-transaction read.
The row lock serialises concurrent senders, so seq values are unique and
ordered, and a conversation created in that transaction is still visible.

### Deletion has two distinct meanings

Delete-for-me writes a `MessageHide` row for that member only. Delete-for-
everyone sets `deletedForAll`, clears `body` and `mediaPublicId`, and renders one
`Message deleted` tombstone to every member. The sender may do this within one
hour; a group owner/admin may also do it under the group permission table.

### Message reports are narrow by construction

`MessageReport` stores the reporter, conversation, reason and the reported
message ids only. The moderation view is responsible for adding the allowed ten
messages of context before and after; no other conversation content is copied
into the case or into audit metadata.

### Realtime is pointer-only, with polling as the contract

Push events carry five fields and no content: type, conversation id, seq,
sentAt and a one-letter hint. `safePointer()` rebuilds the object so an extra
property cannot reach the wire. Tokens are 15 minutes, subscribe-only on the
caller's `inbox:<id>` channel; the root key never leaves the server.

`GET /api/inbox/sync` is not a fallback afterthought: it is the delivery
contract. It returns an ETag and 304s unchanged inboxes, and it is what a
client uses when `REALTIME_MODE=polling` from day one. The breaker opens after
three transport failures for 30 seconds; publishes happen in `after()` so a
realtime failure can never roll back a committed message. We chose Ably over
self-hosted WebSockets because serverless Vercel instances cannot hold socket
state, and over SSE because it still spends a function invocation per open
connection. The cost is the 500 MAU free cap, documented in `CAPACITY.md`.

### Messaging screens are server-rendered with a local outbox

The thread and inbox are server components using the same membership-checked
service as the API; the browser cache is an offline read and an optimistic
send, never the authorisation path. The outbox id is the `clientMessageId`, so
a replay after reconnect cannot double-send. A failed 4xx keeps the item in the
outbox marked failed rather than silently dropping the student's words; only
a confirmed send or an explicit discard removes it. Group details derive
permissions from the role returned by the server, not from the browser's guess.

### Messages are not end-to-end encrypted

Messages are stored server-side so members can read them on any device and
private images can be authorised per access. This is stated in the privacy
policy and here, not implied away by the private-media delivery.

## Phase 4 scaling amendment (December 2026)

### The gateway is held only while the inbox is open

The browser requests a token and connects only on `/inbox` and thread pages.
It closes the socket after 60 seconds hidden or 60 seconds without interaction
and reconnects on the next visible interaction; the 30s inbox poll and 5s thread
poll continue as the fallback. Tokens stay at 15 minutes, below the one-hour
ceiling, and are subscribe-only on `inbox:<userId>`.

A pointer is a hint, not state. The client stores `(conversationId, seq)` keys
and its last seq, fetches `?afterSeq=` on resume, and treats a pointer more than
one seq ahead as a gap that the afterSeq loop must fill. Optimistic rows are
matched by `clientMessageId`, so a replay replaces the local row instead of
duplicating it. This is why a pointer never carries content and why a missed
pointer cannot lose a message.

### Pulse keeps the ETag poll and never uses the gateway

Feed viewers do not hold Ably connections. The New posts pill keeps its
authenticated ETag/304 check, now at a 45s base cadence only while visible and
focused, stopped in Data saver and offline, with exponential backoff to five
minutes after failures. Pushing per-post pointers would spend the message quota
for every viewer and would hold connections against the free-plan cap; the
server still authorises sharing per audience before anything is returned.

### Large groups are paced and have no read receipts

A group with more than ten active members enforces a two-second per-sender
cooldown after the last non-system message, on the server and in the composer.
The cooldown starts at the first real message, not at group creation. Group
headers return every member's read cursor as zero except the viewer's own, so
the API cannot power a read receipt; DM read cursors keep their existing
behaviour. No group read pointer is published.
