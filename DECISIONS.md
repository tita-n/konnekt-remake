# Decisions

Decisions are recorded when they change behaviour in a way a future maintainer would question. “Because the spec said so” is not repeated here.

## Product and model

### Usernames are globally unique

The spec asks for a username that is unique within a university. Login by username then becomes ambiguous across tenants, and mentions/search would need university context everywhere. Usernames are **globally unique** instead, while the profile still shows the university. This is a deliberate deviation; it removes an entire class of ambiguity and keeps `/@username` meaningful inside one app.

### `SignupDraft` exists so proof can precede an account

The designed order is: pick university → prove studentship → create account. Student-email and ID-card proof need somewhere to live before a `User` exists. A draft holds the proof, a password **hash**, and expires after 24 hours. Account creation consumes it atomically. The alternative — creating an unverified account first — would orphan accounts, leak usernames early, and invert the screen order.

### `PasswordResetToken` and tenant fields on `Session`/`EmailCode`

Reset tokens are hashed, single-use and expire. `Session` and `EmailCode` carry `universityId` so they are tenant-scoped like everything else. `RoleInvite` is tenant-scoped when it is for a university and platform-scoped when it is not.

### Staff invitations require an existing account

An invitation is bound to an email address and accepted by a signed-in user with that address. If the invitee has no account, the invite page directs them to sign up (on an active university) and return. Building a second, parallel signup path for staff would duplicate the most security-sensitive flow in the product for a rare case.

### Phase boundaries are hard

No placeholder tables or endpoints exist for posts, feed, communities, events, messaging, Campus Voice, push or marketplace. Their tabs are final empty states with real copy; Create options say “Coming soon”; platform flags exist but do nothing until their phase ships.

## Tenancy and data

### Tenant isolation is a client extension, not discipline

`tenantDb(universityId)` injects `universityId` into every tenant read/write/delete and removes platform models from its type and runtime surface. A query that forgets a filter still cannot cross tenants. Platform-only code imports the unscoped client, and ESLint blocks that import everywhere else. Integration tests prove reads, writes, upserts and role boundaries.

Prisma cannot express `universityId` on `findUnique` or single-row `update`/`delete` (unique where inputs), so the extension verifies ownership with an unscoped lookup before running the unique query. Writes still name the tenant, but safety does not depend on the caller doing so.

### Hard guarantees live in Postgres

Raw SQL migration `20261117133000_hard_constraints` adds partial unique indexes for: one verified student per matric per university; one pending request per user; one approved request per matric per university; case-insensitive email uniqueness; one role per user/university. It also installs a trigger that rejects `UPDATE`/`DELETE` on `AuditLog`. Application bugs cannot bypass these.

### Audit metadata excludes personal data

Audit rows store actor id, tenant, action, target id, reasons/status changes and counts. Names, emails, matric numbers and image references stay out of metadata. The log’s purpose is accountability, not surveillance.

## Auth and security

### Custom auth with database sessions

Passwords use Argon2id. Sessions are random tokens stored hashed, delivered as httpOnly/Secure/SameSite=Lax cookies. CSRF is double-submit bound to the session token via HMAC. Every sign-in rotates the session; suspension, role removal and university switch-off revoke sessions immediately. Server actions and route handlers re-check authorisation and tenant scope; the UI is never the authority.

### Strict CSP with a per-request nonce

Middleware generates a nonce, sets a strict `script-src` with `strict-dynamic`, and passes the nonce to the app. In production Next’s scripts and the external theme initialiser share the nonce. The theme script is an external cached file, not inline JS; no inline event handlers exist. In development Next’s HMR generates a separate nonce, which produces a hydration warning; production is clean and enforcing.

### ID images are private assets, deleted on decision

Cloudinary uses `authenticated` delivery; reviewers receive a 120-second signed URL only after an authorisation check. Local development stores files in `.private-media` behind the same authorised route. Uploads are re-encoded with `sharp`, which strips EXIF and rejects non-images. Decision deletes the image from storage and nulls the reference in one transaction. Avatars are public and re-encoded to 512 px WebP.

### Accent contrast is gated in the product

A university accent is used on both themes and as a button background. Saving requires ≥3:1 against white and the dark surface, and derived text ≥4.5:1 on the accent. The settings form previews failures and disables saving; the server re-validates. Tinted accent surfaces are derived with CSS `color-mix`, so they follow the active theme.

## PWA and offline

- Serwist is bundled only for production builds; development does not register a worker.
- The worker precaches the app shell and `/offline`, caches navigations, and never caches `/api/*` (so account data cannot be replayed between users on a shared device).
- `skipWaiting` is off: a new version waits for the user, who sees a reload toast. This avoids swapping the worker mid-form.
- Install prompt appears only after a second visit and is dismissible forever. Chrome installability checks report zero errors.
- Offline is honest: the cached shell or `/offline` appears, and the app never pretends a write succeeded.

## Design system

- Flat Material 3 Expressive; glass only on the top bar, bottom tab bar and bottom sheets, with a solid fallback for reduced transparency, Data saver, low memory/CPU or no `backdrop-filter`. Blur is never animated. Create is the only skeuomorphic control.
- Contrast is verified by axe (serious/critical must be zero) and Lighthouse. `--fg-subtle` was darkened to meet 4.5:1 on both the page background and white.
- Mobile-first at 360–414 px; admin consoles use a sidebar on desktop and horizontal navigation on mobile.

## Phase 1 — Pulse, visibility and moderation

### Audience paths are data, not labels

An audience is stored as an ordered academic path (`university`, `college`, `faculty`, `department`, `level`) or the single sentinel `PUBLIC`. The feed turns the viewer’s path into exact path equality filters and lets Postgres return candidates from the ranking index. Every returned row is rechecked with `canSeePost` before serialization. Exact arrays avoid prefix/abbreviation collisions, and the service recheck means a future query mistake cannot widen visibility by itself.

### Hidden means nonexistent

Unauthorised posts, comments and profiles return the same `notFound()` response as missing ones. Blocks are checked in both directions for posts, comments and profiles. Removed posts stay reachable by direct detail for their original audience, with a moderator notice and reason; deleted posts are gone for everyone. This is deliberate: authors and moderators need the removal record, while deletion is the author’s irreversible exit.

### Reports are one per student per target

A partial unique index prevents duplicate reports, and the API checks it before writing. Moderation actions are append-only and carry the reason, moderator and optional strike. Removal and warning issue expiring strikes; three active strikes flag the account for review. Nothing auto-bans, and no moderation action can be edited or deleted from the product.

### Blocks are symmetric; mutes are private

A block hides both students from each other everywhere, including profiles, and is indistinguishable from absence. A mute only removes the muted author from the muter’s feed and hashtag results. Enforcing this in services rather than feed queries is what keeps direct links honest.

### Offline never pretends a write succeeded

The service worker is NetworkOnly for `/api/*` and navigations. Offline Pulse reads the last page cached for that account. A post composed offline is written to the outbox and the composer says it is queued; it is sent once on reconnect with the original idempotency key. Logout deletes the IndexedDB database, Cache Storage and account-scoped local storage. On a shared phone the next student cannot read the previous student’s feed or outbox.

### Feed ranking uses a keyset, not offsets

`rankAt` plus `id` gives a stable total order and a `(rankAt, id)` keyset cursor. The feed index is `(universityId, status, rankAt, id)`, so the first page is an index scan and later pages continue from the same key. Audience filtering is applied to the index scan rather than forcing a sort. The measured plan is recorded in `docs/PERFORMANCE.md`.

## UI sync audit

### Presentation stays separate from platform security

The UI sync was accepted as a visual and seed change, not as a development-mode
shortcut. A mock Prisma client/failover, relaxed production env validation,
fail-open rate limiting, optional Turnstile, production local-disk media/email
fallbacks and a weakened CSP were reverted. Development conveniences belong
behind explicit development branches, never in the default client or the
production boot path.

### The public preview is intentionally minimal

A logged-out `/p/[id]` renders a blurred first line only for a `PUBLIC` post.
Narrower audiences render generic copy. No author, avatar, count, media or
university name is rendered, and the response stays `noindex, nofollow`. A
share preview must not become a side channel for content or identity.

### Nova University replaces the Demo tenant

The seed now models one fictional Nigerian campus, Nova University, with 52
students, 440 posts, 45 questions and 45 polls. The production seed guard is
unchanged. Academic nodes persist `parentPath`; this was missing in the UI
sync and made a second seed collide on the new Law college/department names.

### The design showcase is not a product surface

The `/design` gallery is retained as a presentation artifact. Its dynamic
preview route calls `notFound()` in production and is not linked from the app.
The unrequested `/admin/audit` screen was removed rather than becoming a new
feature.

### Accessibility is part of the definition of done

Serious/critical axe violations block release. The sync's selected-chip and
answered-badge contrast failures were fixed at the token/component level, not
suppressed in the test. The report radio keeps a real native input, and poll
auxiliary labels avoid colliding with the option field names.

## Phase 2 Communities (November 2026)

### Community posts are a separate audience kind

A community post stores `communityId`, `audienceKind = COMMUNITY` and an empty `audiencePath`. `canSeePost` rejects it, so it can never leak into an academic feed, hashtag or profile path by accident. `canSeePostInCommunity` is the only read rule. Reposts inherit the original community, and a community post cannot also be academic.

### INVITE_ONLY is a 404, not a locked door

For non-members, INVITE_ONLY communities are omitted from discovery, suggestions, search and direct lookup. The page returns the same response as a nonexistent slug. REQUEST communities expose metadata so a student can ask to join, but content, resources and the member list stay member-only. Archived communities are readable by existing members and read-only.

### Names are normalized before uniqueness

Community names strip accents, punctuation, spaces and common lookalikes, then check reserved university, academic, official, SUG and admin terms. Both the normalized name and slug are uniquely indexed per university. The database, not just the service, is the final guard.

### The last-owner guard is a database trigger

Service checks can race or be bypassed by a future caller. A trigger rejects removing or demoting the last active owner. The trigger originally returned `OLD` from `BEFORE UPDATE`, which silently reverted every membership update; the follow-up migration returns `NEW` for updates while preserving the delete guard.

### Invite tokens are hashed and narrow

Invite tokens are 32 random bytes encoded as base64url, stored only as SHA-256. Links expire (default 7 days, maximum 30), active invites are capped, and each link has a usage cap. User-targeted invites bind to a specific account. Accepting an invite still runs the same membership and ban checks as joining.

### Resources are private by default

Community resources are stored in private object storage and served through a short-lived signed URL after a server-side membership check. Allowed types are PDF, Office, text and images up to 10 MB, with a 200-resource cap per community. A resource is never a public object URL.

### Onboarding gets a skippable third step

`User.onboardingCompletedAt` is the authoritative gate. Existing verified users were backfilled by migration; new users can choose interests, join suggested communities or skip, then enter the shell. The login landing and shell guard both use the same field.

## Limitations and open items

- **No staging deployment has been run.** The environment has no Vercel/Neon/Resend/Cloudinary/Upstash/Sentry credentials. `docs/STAGING.md` and the hardened deploy workflow are ready; apply migrations and run `deploy.yml` once the accounts and secrets exist.
- **Lighthouse 12 has no PWA category.** Installability is asserted by `scripts/check-pwa.mjs` (manifest with name, icons, start URL and a served service worker) instead of the removed category score.
- **Logo uploads are square-cropped** using the avatar pipeline. A dedicated non-square brand pipeline can come with the media phase.
- **Moderator/Official roles are modelled and grantable** but have no Phase 0 screens beyond vouching (Official). They are not fake permissions; their future capabilities are simply not built.
- **Deletion is a 30-day soft delete.** A scheduled purge job is intentionally out of Phase 0; the data model records `purgeAfter` so the job has a contract.
- **Sentry is installed but not initialised yet.** The SDK is kept patched and its DSN is validated when present, but no Sentry client is started; enabling error monitoring is a separate task. Production env validation does not require it.
- **No staging deployment for Phase 1 either.** No Vercel/Neon/Resend/Cloudinary/Upstash/Turnstile/Sentry credentials were available. The production build, seed, full unit/integration/Playwright suites and local EXPLAIN plans were verified; deployment awaits secrets.
- **Post images use the same Cloudinary adapter as avatars.** Authenticated ID assets remain private; post media is public by design. A dedicated media pipeline for video or large galleries is out of Phase 1.
- **Feed performance is measured on the local seeded dataset.** The plan, not an absolute latency promise, is the portable result; production p95 should be rechecked after real traffic and Neon warm-up.

## Hardening (November 2026)

### E2E has a dedicated database, not a convention

Playwright starts its own server on `:3101` with `DATABASE_URL` replaced by `E2E_DATABASE_URL`. The guard requires a different database name ending in `_e2e` or `_test`, refuses production-looking hosts and requires an explicit opt-in for any remote database. CI seeds the demo database separately, snapshots users/posts, runs Playwright, then diffs the snapshots. The demo seed no longer cleans up E2E markers because e2e never reaches it.

### Production assertions are dependency-free at boot

The instrumentation entry point deliberately does not import the Zod env module. That import was bundled into middleware and added ~25 kB. A small startup check validates the same required names/shapes, while the full schema still runs on every route import. Middleware stays at 34.1 kB (1 kB above the audited 33.1 kB baseline for the startup check).

### Security invariants are executable, not prose

`security/headers.snapshot.json` makes any header loosening a diff. `scripts/security-invariants.mjs` runs the real production server with an unreachable Redis, asserts write endpoints return 429, checks the demo seed refuses production, and starts a second server with an unreachable database to prove it returns 503 rather than serving data. `tests/unit/security-fallbacks.test.ts` covers storage, email and Turnstile fallbacks.

### Fonts are self-hosted, not fetched during CI builds

`next/font/google` fetched font files during `next build`. Several CI jobs
build in parallel, and a rate-limited Google Fonts response failed a build with
a `next/font` parse error. The same Latin variable files are now vendored under
`src/fonts` and loaded with `next/font/local`, so builds are deterministic. The
families and weights are unchanged and both are SIL OFL 1.1.

### Next.js takes the 15.5.29 patch

The earlier audit kept 15.5.28 because the only benefit then was a PostCSS fix
already covered by the override. A later `npm audit` shows three moderate
runtime advisories in 15.5.28 (SVG image-optimizer bypass, HttpOnly cookie
exposure on edge routes, and response injection) with a semver-patch fix in
15.5.29, so the patch is taken rather than deferred.

### Prisma 6 advisories are deferred, with an expiry

Both remaining highs are in Prisma's v6 CLI config loader (`deepmerge-ts`, `effect`). They are build-tool only and receive trusted repository config. Prisma 7 changes the config file and client generation, so it is a separate migration. The allowlist entries expire 2027-01-15; CI rejects unlisted/expired entries. Every other critical/high/moderate advisory was fixed in this branch.

### Budgets and guards are checked against the repository

`perf/baseline.json` records the measured build and Lighthouse result; key routes may not grow more than 10% without an explicit baseline update. `ci/test-floor.json` enforces 85/18/26 (Phase 2 current) and rejects skipped/focused tests. `.github/ui-guard.json` blocks UI-only branches from touching schema, services, auth, APIs, actions, workers, dependencies, env, security, performance or test infrastructure. CODEOWNERS requires owner review for the same paths.

### Staging is prepared, not deployed

The deploy workflow validates environment variables before migrations or Vercel, then runs a read-only smoke test after deployment. `docs/STAGING.md` lists the accounts, values, GitHub secrets, SPF/DKIM, Cloudinary and Turnstile setup. No credentials are invented or committed.

## Stabilization pass (November 2026)

### Feeds are strictly reverse-chronological

The reported “grouping” was the narrower-audience boost: `rankAt` added ten
minutes per audience layer, so level posts clustered above newer campus posts.
Every feed view now orders by `(createdAt DESC, id DESC)` with a paired keyset
cursor, a repost appears at repost time, and an edit never changes order. The
legacy `rankAt` column stays for compatibility but is no longer read. Cursors
issued before the change still decode.

### Replies store depth, display three levels

Replies may nest up to a safety maximum of 20 stored levels; the earlier
one-level limit was functional, not visual. The thread loads once (bounded to
1,000 comments) and display flattens at level 3, where a deeper reply shows
“Replying to @name” with a jump link. This keeps query count flat while allowing
long chains, and the client reveals replies beyond the first two on demand.

### One overlay dismissal contract

Native `<dialog>` gives Escape, focus trapping and focus return. On top of it,
`useOverlayDismiss` pushes a history marker so Android back closes the top
overlay, closes on a route change, and compares outside taps against the panel
rather than the full-height sheet wrapper (the old bug: taps above the sheet hit
a wrapper element and never reached the dialog). Sheets add a downward swipe.

### Idempotency is a per-user claim with a 24-hour result

A mutating request may carry `Idempotency-Key`. The first request claims it with
one atomic insert, a concurrent duplicate waits then replays the stored status
and body, and a 5xx releases the claim so a retry can run. Claims are scoped to
one user. Posts already had a unique key; comments, community create/join,
event create/RSVP and reports now use the shared claim. Client composers keep
one key per intent and disable the control while pending.

### The Create sheet reflects what is built

Post, Question, Poll, Community and Event open their real screens. Campus Voice
remains the only “Coming soon” option. “Post an announcement” appears only for
official-account staff and administrators and opens the official composer.

### Platform pages carry no university brand

The welcome page and design gallery no longer name a seeded university. All
university branding is read from `University` (name, logo, accent) and appears
only after a university is chosen or a student is signed in. New tenant-level
checks: a CI guard rejects a seeded or real university name literal anywhere in
`src`, and the e2e seed contains a second tenant (Lakeside University, different
accent and domain) so a branding leak fails a test.

### Vouching is shown whenever the university enables it

The signup card used to appear only when a voucher existed, which made an
admin's “vouching on” setting look broken. The card now follows
`vouchingEnabled`; when no reviewer or official is listed, the vouch screen
explains that and offers the working alternatives instead of redirecting.

### The demo seed shows real media and a live event

Events and communities get varied cover, icon and banner art served from
`/seed` (the URL helpers pass app-relative paths through instead of building a
Cloudinary URL), the critical registration notice has a PDF attachment, the
live event is relative to seed time, and attendee lists are populated. This art
is demo-only and never uploaded to Cloudinary.

### The academic tree is cached per instance for 60 seconds

Every request used to load the viewer's department plus every academic node in
the university. The tree changes rarely and is identical for all viewers in a
tenant, so it is cached for 60 seconds per server instance. Admin mutations call
`invalidateAcademicTree`; the staleness window is bounded and never affects
authorization (the post/community rule still rechecks the viewer's path).

### One image delivery helper with named widths

`src/lib/media/image-url.ts` is the only place that builds a Cloudinary URL.
Only five named widths exist (`avatar`, `thumb`, `card`, `cover`, `full`) with
`f_auto,q_auto,c_limit`. Ad-hoc widths were how a free plan would spend 25
credits on transformation sprawl. Demo `/seed` paths pass through untouched.

### Capacity is documented against the vendors, not assumed

`docs/CAPACITY.md` records the verified free-tier limits, monthly usage at 500,
2,000 and 5,000 users, the first limit to break (Vercel's non-commercial Hobby
rule, then 1M invocations at ~1,700 monthly actives), upgrade triggers, the
degradation ladder and where to monitor each service.

## Reposts and drafts (November 2026)

### A plain repost is a profile record, not a post

`Post` keeps its dual role for quotes, but every `REPOST` row now carries a
`RepostKind`. `PLAIN` rows are profile-only: every feed, hashtag, bookmark,
search and community query excludes them, while the author's Posts tab includes
them and labels them “reposted”. A quote is a `QUOTE` row with the author's
comment and stays a real feed post that embeds the original.

The alternative — a separate `Repost` table — would have required rewriting
every existing feed, bookmark, report and moderation path at once. Keeping one
row type, with an explicit kind and query guard, preserves those paths and the
moderation record.

### One repost per user per original is a partial unique index

Two partial unique indexes enforce `(authorId, repostOfId)` for `PLAIN` and
`QUOTE` separately, ignoring soft-deleted rows. That makes undo-then-repost
possible and lets a student both repost and quote the same original. The
migration keeps the earliest duplicate per kind, soft-deletes the rest, and
recomputes `repostCount` as the count of distinct active plain reposters.
`repostCount` deliberately does **not** include quotes; quotes are separate
feed posts with their own reactions and comments.

Counters move inside the same transaction as the insert/delete. A concurrent
duplicate loses the unique race and returns the winner's id, so the counter can
never be incremented twice. Moderator removal follows the same kind split: a
removed `PLAIN` repost decrements the original's `repostCount` and leaves the
community `postCount` alone, because a plain repost never incremented it. A
removed `QUOTE` behaves like any other removed community post.

### Reposting a repost resolves to the original

Both the client and the service resolve a repost target to the root original
before checking visibility, blocks, self-repost and audience. A quote therefore
cannot be used to launder a hidden original: the embedded card is rechecked
against the viewer, and a blocked, muted, removed or deleted original renders an
unavailable state with no author or body.

### Drafts are local-first, then versioned

The composer writes to an IndexedDB `drafts` store after a 300 ms trailing
debounce. Every record is namespaced by user id, and the whole database is
deleted on logout, so a shared phone never exposes the previous student's text.
Unsent image blobs stay on the device; uploaded media are stored as references.

The server copy is a PUT upsert keyed by a device-generated `clientDraftId`
(unique per university and user). It carries a monotonic version and the device
timestamp. A lower version, or the same version with an older timestamp, gets a
409 with the current draft instead of overwriting a newer tab. The 2-second
server debounce is flushed on blur, `visibilitychange`, `pagehide` and the
`online` event with keepalive.

Limits are product decisions: 20 drafts per student, 30-day purge, 10 KB plus
media references, and 120 saves per hour. Drafts are private to the author,
tenant-scoped, cascade-deleted with the account and included in the data
export. Auto-restore only considers a draft newer than seven days for the same
composer context (`post`, `question`, `poll` or `community:<id>`).

### The e2e web server is ready when the health route answers

Playwright's `webServer` probe now waits on `/api/health` with a 300-second
budget instead of the app shell with 120 seconds. The shell probe compiled every
shared layout before replying, so a cold dev server could miss the window. The
health route compiles quickly and also proves the e2e database is migrated; the
tests themselves and their timeouts are unchanged.

### Posting is optimistic through the outbox

Every submit writes the idempotent outbox item and navigates to Pulse at once.
Pulse renders the item as “Posting…” at the top, flushes it with the original
idempotency key, then reconciles with the server. A 4xx stays in the outbox with
Retry; a successful send deletes its draft (idempotently) and the local copy.
The previous direct-POST composer is gone, so there is one path for online,
offline and retried posts.

## Migration-safe deployments (November 2026)

### The GitHub Deploy workflow is the only deploy path

Vercel's Git integration is kept connected for repository metadata and PR
comments, but automatic Git deployments are disabled with
`"git": { "deploymentEnabled": false }` in `vercel.json`. Every deployment now
goes through `.github/workflows/deploy.yml`, which runs automatically after a
successful `CI` run on `main` and can still be dispatched manually for staging.
The automatic path is guarded by `workflow_run` matching `CI`, `push`, `main`
and a successful conclusion; it checks out the exact CI commit and refuses to
deploy it if `main` has already moved on.

The order is fixed and each stage depends on the previous one: validate the
staging environment and the runtime/migration database agreement, run
`prisma migrate deploy` against the unpooled URL, deploy to Vercel, then smoke
the public staging domain. No stage uses `continue-on-error`, so a failed env
check, migration, deploy or smoke fails the workflow loudly.

This closes the race where Vercel could deploy a merge before its migration had
been applied. The cost is that a Vercel dashboard Git push no longer deploys;
maintainers must use the workflow, including for rollbacks that need a deploy.

### Migrations expand first and contract in a later release

A migration that ships with application code must be compatible with both the
old and new application versions while the rollout is in progress. Additive
changes (new nullable columns, new tables, new indexes, defaults, backfills)
ship first. Destructive changes wait for a later release, after the previous
application version no longer reads or writes the affected shape:

- drops of tables, columns, indexes, types, constraints or other objects
- renames of tables, columns, indexes or types
- `NOT NULL` added without a default
- `SET NOT NULL` on an existing column (a default does not backfill old rows)

The contract migration is its own reviewed change. This costs an extra release
for a rename or drop, but it prevents a deploy from breaking requests that are
still served by the previous version.

### Destructive DDL needs a reviewed annotation

`npm run lint:migrations` runs in CI before `prisma migrate deploy`. It fails a
migration that contains destructive DDL unless the migration carries:

```sql
-- migration-safety: destructive-approved: <why this is safe now, with review reference>
```

The annotation must include a reason; a bare marker is rejected. Adding it is a
deliberate exception reviewed with the migration, not a way to silence the
check. Migrations that predate this policy are frozen by SHA-256 in
`scripts/migration-lint-baseline.json`; editing one fails the lint as well as
Prisma's checksum, so history cannot be rewritten to evade the rule.

The lint also verifies that `src/lib/db/migration-manifest.json` names the
newest migration directory. That manifest is what the running build expects;
`npm run db:manifest` updates it when a migration is added.

### Health fails when the database is behind the code

`/api/health` keeps its database reachability, required-table and adapter
checks, and now compares the manifest's expected migration with the newest
successfully applied row in `_prisma_migrations`. A mismatch returns `503` and
reports `migrationReady: false` with the expected and applied names (never
credentials). This makes the smoke test fail when `migrate deploy` did not run,
ran against another database, or left the schema behind, instead of shipping a
deployment that only fails on its first request.

## Performance series (November 2026)

### Functions move to Frankfurt before Redis does

The staging diagnostic measured the function in Vercel's default `iad1` while
Neon was in `eu-central-1`: a warm database round trip was 91.6 ms and a warm
Redis ping 97.6 ms. Those are Atlantic crossings, so the first region change is
to put functions in `fra1` via `vercel.json`. Cape Town (`cpt1`) is available on
Vercel and Upstash, but Neon has no African region, so it would add a
transcontinental database hop to every query. `fra1` keeps functions, Postgres
and Redis in one datacentre; the last mile to campus remains, but no request
crosses an ocean. Hobby supports one function region, which is enough here.

Redis must be recreated in `eu-central-1` and its URL/token updated in the
staging and production environments; rate-limit keys are ephemeral, so this
loses no durable data. No Neon migration is required.

### Feed filter values are parsed in one place

The Pulse chips include Communities, but `/api/feed` had its own whitelist that
omitted it and fell back to `all`. Selecting Communities therefore showed
academic posts instead of joined-community posts. `parseFeedFilter` in
`src/lib/domain/posts.ts` is now the only parser, and an integration matrix
checks every chip against every audience kind. Unknown values still fall back to
`all`, so old links keep working.

### Announcement option follows the actual permission

The Create sheet used to offer "Post an announcement" for a bare `OFFICIAL`
role, a community `MODERATOR`, or an assigned official account. `/official/compose`
only accepts platform/university admins and official-account staff, so the
other two roles got a 404. `canAnnounce` now mirrors the page guard and is
unit-tested independently of the component.

### Latency and depth are measured, not inferred

`npm run perf:latency` starts a fresh production server for each of 0, 60, 120
and 200 ms of injected Postgres latency (and Redis REST latency when configured)
and records median TTFB, query count and maximum in-flight query depth. Depth is
computed from the instrumentation intervals; sequential awaits do not inflate
it. The test prints a table and writes the raw runs to `perf/`.

### Reads are grouped by dependency, not by service

`getFeed` now loads relationships and joined communities, then the page, then
membership/reaction/bookmark/repost/poll state in one parallel wave. Serializing
the rows is pure and no longer re-queries the access map. `listEvents` loads the
page and the happening-now carousel together, then membership, RSVP/ticket state
and attendee previews in one wave. `listDiscoverCommunities` starts trending and
suggested alongside its viewer lookups. The query budget test measures
`sequentialRounds` from the same instrumentation as the trace, so a parallel
`Promise.all` does not count as several round trips.

The feed still issues 11 queries (down from 15) and communities 22 (down from
24). Collapsing those to three queries needs a joined read model or raw SQL;
that is not claimed here.

### Session resolution is one indexed read

`getSession` used to read the session row and then the user row, adding a
database wave to every request. It now selects the session, user, roles,
university and department node in one Prisma read. The hourly `lastSeenAt` touch
is fired without awaiting, so it cannot delay the response. `loadSocialViewer`
uses the department already attached to the session and only loads the academic
tree (cached for 60 s) when the cache is cold. Middleware still performs no
database work.

### Rate limiting has a local burst layer and a Redis circuit breaker

Every policy now checks a per-instance memory bucket before calling Upstash.
The local bucket can only deny earlier than the global sliding window, never
allow more, so a single instance cannot be used to bypass the shared limit.
Abusive traffic stops reaching Redis once the local bucket is full. If Redis
fails three times in a row, a five-second per-instance breaker opens and
requests fail closed without hammering the store. In development the existing
in-memory store remains the fallback; production without Redis still denies
because env validation should have prevented that state.

No shared read cache was added. The measured database cost is dominated by
query count and protocol round trips, and a cache would have to solve
per-viewer visibility, blocking, community membership and stale revocation at
the same time. That is a larger correctness surface than this pass can verify,
so the decision is to keep request-scoped loading.

### The client Router Cache is not used for account pages

A 20-second `experimental.staleTimes.dynamic` window was prototyped and removed.
It reduced tab-switch fetches, but the Playwright suite showed that RSC payloads
are keyed by URL, not session. A context that swapped session cookies without a
login action could receive the previous account's cached Pulse/events payload.
`revalidatePath` on login/logout fixes the normal flow but not every possible
session transition, so the tradeoff is not safe on a shared phone. The existing
per-account IndexedDB feed/outbox cache and optimistic posting remain; no shared
Router Cache is enabled.

### Session resolution uses one simple-protocol statement

The session read used to join user, roles, department and university through
Prisma and cost five wire replies. It is now one `$queryRaw` JSON statement.
The query is platform-level by token hash and deliberately does not use
`tenantDb`; it returns one session and is covered by the same session tests and
E2E shared-device checks. Dates are rehydrated in TypeScript.

Relation loading on feed, event and community pages uses
`relationLoadStrategy: "join"` (Prisma `relationJoins` preview). It reduced query
counts but not every extended-protocol wait, so it is not claimed as the whole
fix. The remaining gap is recorded in `docs/PERFORMANCE-LEDGER.md`.

## Campus login and review-time hints (December 2026)

### `/login?campus=<slug>` brands the form; the last campus is a slug-only cookie

The login page reads a validated slug from the query first, then from the
first-party `konnekt_last_campus` cookie (one year, Secure in production,
SameSite=Lax, not HttpOnly so the picker can set it before sign-in). It renders
only fields already public in the university directory and a status line.
Unknown or invalid slugs render the neutral login. A successful login writes the
cookie from the server.

### Review-time hints need ten recent decisions

The public directory exposes `reviewTimeHint` only when a university has at
least ten approved/rejected verification decisions in the last 30 days. The hint
is a coarse median bucket (hours/day/2–3 days), never a per-request estimate.
`PublicUniversity.status` is exposed so signup and login can explain a campus
that is on the waitlist or switched off without inventing another status source.
## Tab cache scope (December 2026)

### The cache key carries a viewer-scope token, not just the account id

Memberships, blocks, mutes and roles can change while the account stays the
same. The session read adds a cheap `scopeVersion` composed from the user row,
community-membership count/latest update, block and mute counts, and role
assignments. The Events and Communities caches include it in the key; a change
purges the account's cached tab payloads and misses the old entries. A
successful mutation clears every tab payload so blocks, leaves and removals
show on the next read. The Next.js Router Cache is still not used.
## Real-user monitoring (December 2026)

### Aggregate histograms, never raw events

Lab timings cannot see a phone's network, cold starts or Frankfurt distance. The
browser sends a strict, template-only payload at most once a minute to a
rate-limited endpoint. Events live in instance memory and are merged into fixed
histograms at most once a minute, one row per route template, metric, hour,
connection class and region. Storing raw events would create a PII surface and
a much larger database for little analytical gain. Percentiles are therefore
bucket estimates, which is enough to find a route regression.

### Data saver is a hard skip

A sampled session is not measured at all when `saveData` is set, when offline,
or when the browser lacks `PerformanceObserver`/`sendBeacon`. The client never
retries or queues a failed beacon.
## Message moderation (December 2026)

### Report review is bounded context, not conversation access

A moderator opening a message report gets the reported ids plus at most ten
messages either side, capped at 21 rows. The report itself stores only ids, the
reason and optional details — never a copy of the text. A decision is KEEP or
REMOVE only; removing nulls body and media on every reported message, writes one
`ModerationAction` per message, resolves the report and audits the count. Reusing
the post-report suspend/warn flow would have implied conversation-wide access
and account sanctions that the message report does not justify.

### Data export includes messaging; deletion erases content now

The account export adds the user's authored messages, conversation
memberships (conversation type/name, not other members' content) and reports
they filed. Account deletion keeps the 30-day `DELETED_PENDING` record, but
authored message bodies and media are erased in the same request and replaced
with the “Message deleted” tombstone other members already see. That matches
the privacy policy and avoids leaving readable content behind during the grace
period. The profile row itself is still purged after the 30 days.

## Admin safety (December 2026)

### Platform recovery is a workflow, not a console action

A locked-out platform admin cannot approve their own recovery, and no web role
may grant `PLATFORM_ADMIN`. Recovery is a `workflow_dispatch` job bound to the
protected `staging` Environment with a required reviewer. It restores an
existing account only, never creates or resets credentials, is idempotent and
audits the reason. A web "recovery" endpoint would have to be either
unauthenticated or self-authorising, both worse.

### Platform account changes go through one service

The platform people screen reuses the strict rank/scope decision and adds the
database-backed last-platform-admin guard. Role changes revoke the target's
sessions. Suspending a platform admin deliberately keeps their sessions so the
platform console remains reachable; the shared app API rejects suspended
sessions.

## Staging fix pack (December 2026)

### Event shares are posts with one event reference

A shared event is a normal `Post` with a nullable `sharedEventId`, created
through `createPost` so post limits, moderation, reports and audience rules all
apply unchanged. One student may share one event once per audience kind; a
partial unique index enforces it without blocking a later re-share to a
different audience. The share carries an optional comment and never copies the
event; serialization embeds a viewer-checked card and renders a neutral
unavailable card when the viewer cannot see the event, so a narrower event
cannot leak through the feed, a hashtag page, a preview or a cached payload.

### Purge is anonymisation, not row deletion

Accounts past `purgeAfter` have every identifying field and auth artefact
erased, but the user row remains as a `DELETED_PENDING` tombstone. Posts,
comments, reports and moderation actions reference it, several relations are
`Restrict`, and hard deletion would either fail or erase the moderation trail.
The tombstone cannot sign in (email, username and password hash are gone) and
the status is already rejected by every app guard. A daily staging workflow
sweeps expired accounts; the same purge runs lazily at sign-in so an expired
account can never be resurrected by logging back in.

### Realtime is proven against Ably in staging, not in CI

CI has no Ably key and must stay deterministic, so the loop is covered at the
contract layer there. A separate staging-only workflow mints a subscribe-only
token for one inbox channel, subscribes with it, publishes a pointer with the
root key and asserts the payload has exactly the five contract fields. It skips
with a notice when the secret is absent.

### Review frames cover the new messaging and event-share states

`design/audit-routes.json` adds the empty inbox and the new-message sheet, and
`npm run shots` now captures inbox, inbox-thread, new-message and people into
`design/review/`. The audit contract stays the source of truth; the frames are
the human-review artefact.

## Read policies never depend on Redis (December 2026)

Every rate-limit policy is classified `read` or `write` in `POLICY_KINDS`.
Read policies are per-instance burst limits and never touch Redis: people
discovery and search, inbox sync, username and community-name availability,
and mention search. A GET handler or page loader that used a Redis-backed
policy returned 500 whenever the shared store was unreachable or misconfigured;
that is how the UI audit relay (which renders the production build with a fake
Upstash URL) lost every `/people` state and the add-members candidate list.

Writes, authentication, verification, uploads and expensive exports stay
Redis-backed and fail closed. Data and attendee exports are classified write
because they also write an audit row, and minting a realtime token is a
write-class credential operation. A unit test fails if a read policy is missing
from the memory-only set, so a new read surface cannot silently reintroduce the
dependency.

## A failed UI audit still publishes what it measured (December 2026)

The audit's publish and comment steps use `if: always()`, and the runner writes
`summary.json`/`summary.md` before it exits non-zero for a 5xx storm or lost
sessions. A partial run therefore still publishes its frames, defect list and
the routes it could not measure; the sticky comment names the 5xx routes
instead of claiming the screen was clean.

The per-instance discovery burst is 600 requests a minute per student. A first
page load, a chip switch and a few keystrokes are one human burst, and the UI
audit's five-way concurrency at 120/min rejected ordinary `/people` loads; a
server component turns that 429 into a 500 page. The limit is still a burst
cap, only per instance, and reads never fall through to Redis.

## Phase 5 — notifications (10 December 2026)

**Outbox + five-minute GitHub scheduler, not Vercel cron.** Vercel Hobby cron
(legacy) runs at most once per day, anywhere within the hour; Pro is required
for minute intervals. Vercel's beta Schedules reach 15 minutes on Hobby but
with a jitter window and a monthly run cap, so neither delivers a message
notification or a one-hour reminder on time. Verified 10 December 2026:
https://vercel.com/docs/cron-jobs/usage-and-pricing and
https://docs.vercel.com/docs/schedules/limits.

A `NotificationOutbox` row is written with the business write; a
secret-protected `/api/cron/notifications` endpoint is called from GitHub
Actions every five minutes. Producers also call `after()` for small recipient
sets, so the common case does not wait for the schedule. The endpoint fails
closed when its secret is missing in production.

**Personal rows, broadcast rows, counters.** Notification rows exist only for
personal items, expire after 30 days and are capped at 200 unread. Announcements
are a published row plus a per-user cursor; audience posts are one
`AudiencePostCounter` per scope plus a cursor. This keeps the per-recipient
storage out of the free Neon tier and makes "5 new posts in your level" one
rolling item instead of five rows.

**Categories that cannot be turned off.** Moderation/account is mandatory in
the preference matrix, and a critical announcement overrides the announcement
switch. The check lives in one pure table used by the settings screen and the
dispatcher, so a request body cannot disable a mandatory category.

**Push is standard Web Push, self-hosted.** `web-push` + VAPID, no vendor SDK.
Endpoint hosts are allowlisted so a forged subscription cannot make the server
call an internal address. Keys are AES-GCM encrypted with an `AUTH_SECRET`-
derived key. Payloads contain no content without an explicit preview opt-in,
and a preview is loaded at send time rather than stored in the outbox.

**Quiet hours are per recipient and timezone-aware.** The window is evaluated
in the university's timezone. Messages, replies, moderation and critical
announcements ignore it; held pushes are retried by later dispatcher runs. A
zero-length window is rejected and reset to the default so a save cannot
silently disable quiet hours.

**Audience pushes are opt-in per scope and rate-limited.** They are off by
default, at most one per scope every 30 minutes, and never sent for College or
Public scopes. The counter claim happens before any send, so concurrent
scheduler runs cannot double-push.

**Mentions are capped at ten recipients per post.** The producer slices the
recipient list and the dispatcher re-slices, so a fan-out bug cannot turn one
post into an unbounded notification burst.

**No new row in the authority matrix.** Phase 5 notification endpoints are
self-service (the caller's own rows/devices/preferences), platform-admin read
only, or secret-authenticated for the dispatcher. None of them grants a rank a
new power over another user, so the generated matrix is unchanged;
`node scripts/authority-matrix.mjs --check` stays the gate.

## Messaging authorization (December 2026)

**One decision, applied on continuation too.** `canStartOrContinueConversation`
is the only messaging authorization table. Earlier code only evaluated the
recipient's `whoCanMessage`, follow and block state when it created a DM.
Every send now evaluates the same table, so switching to `NOBODY` or losing a
`FOLLOWING` relationship closes an existing conversation. A declined pair is
never reused silently; it either starts a new request when policy allows or is
refused.

**Acceptance is recorded, and the database checks it.** `ConversationMember`
carries `contactApprovedAt`. A DM member row cannot be `ACTIVE` without a
recorded policy decision or an explicit acceptance, and a message can only be
written by an active member in the same university and never into a
declined/left/removed DM. The triggers repeat the service rule so a direct SQL
write cannot bypass it.

**Requests are readable, invites are not.** A direct-message request recipient
sees the request thread in order to accept, decline or block, but cannot reply
until accepting. An invited group member cannot read group content until they
join; the Requests tab shows the invite preview.

**Groups keep the follow rule.** A person is added directly only when either
side follows the other; otherwise the row is `INVITED`. The creator's own row
and every directly added member carry `contactApprovedAt`.

**Repair is conservative and reports counts only.**
`scripts/repair-conversation-authorization.mjs` moves a DM back to `REQUESTED`
only when it is active with no acceptance audit, no follow in either direction
and no message from the recipient. Existing seeded or legitimately accepted
pairs are left alone. It is idempotent and prints no ids.

## Fix Pack 2 — colour, rich text and notification targets

**Hex input never crashes the page.** `normalizeHex` accepts only `#RGB` or
`#RRGGBB`, and the contrast helpers fall back to black/white instead of throwing.
The admin form validates on input, debounces the live preview and keeps the last
valid accent until the field is valid again. The root and global error
boundaries are the safety net for anything that still throws during render.

**Mentions are server-resolved, links are allowlisted.** The renderer links a
handle only when the server's mention map contains that user; blocked, muted and
self-mentions are not synced. Only `http`, `https` and bare `www.` URLs become
links; `javascript:`, `data:` and every other scheme stay text. Bio is a first
class mention source with an idempotent backfill.

**Notification links go through one resolver route.** Every personal
notification stores an exact `targetUrl` (including `#comment-...`) when the
producer knows it, and falls back to `hrefFor(type, id)`. Tapping in the centre
or on a push opens `/notifications/open/<row id>`, which marks the row read and
either redirects or shows a friendly unavailable screen when the target is gone
or no longer visible. Opening a post, conversation, event, community, profile or
announcement directly also marks its related notifications read.

**Inbox previews follow the notification preview setting.** An incoming message
body is hidden behind "New message" in the Chats list when the recipient has
previews off; the sender's own last line and system lines stay readable. The
Requests tab always shows enough of the first message to decide whether to
accept, decline or block.

**Scheduling is external, GitHub keeps one daily fallback.** Five-minute
dispatches run from the external cron in `docs/SCHEDULER.md`; the single
`staging-scheduler.yml` schedule runs notifications, announcements and account
purge once a day. This keeps scheduled Ubuntu minutes at roughly 30 per month
instead of over 2,000.

## Fix Pack 3 — read limits and the empty events hub

**A read limit is a state, not a server error.** People discovery/search, inbox
sync, mention search and the other read policies return or render a friendly
paused state with the server's `Retry-After`. The people page catches a 429
from its loader instead of throwing, the explorer, mention menus and inbox show
the remaining pause, and every read 429 carries the header. Writes and auth
limits keep their existing fail-closed behaviour.

**The staging event diagnostic is read-only, not an authenticated app.** Outside
production it may run without `AUTH_SECRET`; the env module supplies an
ephemeral per-process secret that the job never uses. Production still refuses
to start without the real secret. The diagnostic also reports the removal audit
trail (roles and actions only), which is how the single staging REMOVED event was
traced to its creator, a platform/university admin, using `event.remove` twice
with a restore between.

**A removed event is invisible, including to its own RSVPs.** `getMyEvents`,
the hub and the calendar all exclude `REMOVED`, so a stale RSVP cannot resurrect
it. The empty hub now says explicitly that nothing has been posted yet and,
when the viewer is eligible, offers `Create event`; a new account still gets the
explanation without the action.

## Pilot readiness — production environment

**Production is a separate Vercel project, not a second environment in the
staging project.** The existing project keeps serving staging in its Production
slot. Production has its own `production` GitHub Environment with a required
reviewer, its own Neon project, Upstash database, Cloudinary key set, Turnstile
widget, Ably app, VAPID keys, Resend domain, Sentry project and backup bucket.
The staging deploy workflow is unchanged.

**Production deploys are manual, tagged and backup-gated.** A deploy accepts a
`v*` tag or an explicitly chosen full commit SHA that is already on `main` with
a green CI run, requires the typed confirmation, and runs in the reviewed
`production` environment. It validates the full production variable profile,
requires a successful backup run younger than 26 hours, migrates with the
unpooled URL, deploys, and runs the production smoke profile. There is no
automatic production path.

**The production profile is stricter than the boot check.** `check:env --
production` additionally requires the scheduler secret, VAPID keys, Sentry,
the exact Sentry ingest host and a security contact, and refuses staging-only
variables such as `EMAIL_REDIRECT_TO`, `TURNSTILE_BYPASS=1` or a demo seed
email. The boot check keeps its existing boot-critical set so staging behaves
as before.

**The CSP lists exact third-party hosts only.** Ably's documented REST,
realtime and five fallback hosts are listed literally; the Sentry ingest host
comes from `SENTRY_INGEST_HOST` (a bare hostname) so no `*.sentry.io` wildcard
is needed. `frame-ancestors` stays `none`.

**Production bootstrap is not the demo seed.** It creates one real university
from workflow inputs, builds the academic tree from a CSV, and invites the first
university and platform admins by single-use password link. It is idempotent,
audited, refuses anything but an explicit production run, and never creates
demo accounts or a shared password.

## Pilot readiness — observability

**Sentry is inert by default and scrubs before sending.** Without a DSN no SDK
is initialised. Browser Sentry loads as a separate chunk only when a DSN is
present, so the shared First Load budget stays within +10% of baseline; the
server SDK initialises at the server-only Prisma boundary rather than in the
instrumentation hook, which keeps the edge middleware dependency-free. Errors
sample at 100%, traces at 5%, session replay is never installed, and
`sendDefaultPii` stays off.

**Scrubbing is a deny list plus an allow list.** Cookies, request bodies,
query strings, user objects, headers outside a four-name allow list, free-text
messages and exception values, breadcrumb data, stack-frame variables and every
URL identifier are removed. URLs become route templates. The Sentry ingest host
is a bare `SENTRY_INGEST_HOST` value in the CSP, never a wildcard.

**The public health probe is deliberately unintelligent.** `/api/health/public`
returns only `status` and a short build id; the detailed migration/adapter
readiness stays on `/api/health` for operators. An external free uptime monitor
watches the public endpoint, and the scheduler heartbeat is the newest
successful scheduler workflow run, documented in `docs/OBSERVABILITY.md`.

**Error logs carry a type and a bounded code, nothing else.** Service error
paths use `redactedLogLine`; a test scans those paths and fails if a raw error
object or `error.message` reaches `console.error`.

## Pilot readiness — backups and recovery

**Neon's free plan is a 6-hour, 1 GB-change history window, not a backup.**
That was verified on 12 December 2026 from Neon's plans page and free-plan FAQ
and recorded in `docs/BACKUPS.md`. It gives fast recovery inside six hours; the
independent daily dump is what covers anything older, a lost project or a
departure from Neon.

**Backups are encrypted before they leave the runner.** A read-only database
role is dumped with `pg_dump`, encrypted to an age public key, and uploaded to a
private S3-compatible bucket. The private key stays offline; only the public
key is a secret. Dumps are never workflow artifacts. Retention is explicit (7
daily, 4 weekly) and pruned by a tested selector rather than a provider
lifecycle rule.

**The restore drill is a real gate, not a checkbox.** It restores into a scratch
database, compares the applied migration with the build manifest, checks
required tables and requires at least one university, one platform admin and an
active owner for every community. It writes counts and booleans only. The first
local run caught a genuinely stale local database and, after migrating it,
passed; `ci/restore-drill.json` records that result. Automated production drills
use a separate reviewed `restore-drill` environment for the age identity so the
primary key can stay offline.

**Recovery objectives are stated honestly.** Up to 24 hours of loss for the
logical backup path, 6 hours only while the Neon window holds, 15–45 minutes for
a recent branch restore and 1–3 hours for a full logical restore.

## Pilot readiness — brakes

**Capacity is a first-class university setting.** `University.signupCap`
defaults to 500 and counts VERIFIED plus PENDING students. At the cap a new
sign-up joins the existing student waitlist and the person is told plainly;
verified students already on the campus are unaffected.

**Kill switches are server-side and audited.** A singleton `PlatformControl`
row holds global read-only mode, the global switches and the notice banner;
each university's `featureFlags` holds its own switches. The decision is a pure
function (`src/lib/domain/brakes.ts`) used by `assertWrite` in the post,
comment, message, event/RSVP, upload, notification and signup paths, with global
precedence over the campus switch. Every change requires a reason and writes an
audit row. Read-only mode still permits authentication, account export, account
deletion, appeals and support.

**The switch is cached for five seconds.** Brakes are read on the write path,
so a small per-instance cache keeps the database cost negligible while a flip
becomes effective across instances within seconds. Every admin write invalidates
the cache immediately.

**The notice banner is plain text, set by a platform admin.** It renders for
everyone, never contains user content, and is limited to 280 characters with
INFO/WARNING/CRITICAL severity.

## Pilot readiness — support and safety

**Support is a person, not a bot or an issue tracker.** A public help page
offers short answers and a form that creates a `SupportCase`, emails a
confirmation and appears immediately to the campus admin and every platform
admin. Replies use the normal support mailbox; internal notes stay internal.
The form refuses to ask for passwords, codes or ID photos and is rate limited
per address.

**Safety content is public and specific.** The safety centre names campus
security and emergency services first, explains that reports are private, and
tells students to keep evidence. Support is explicitly not an emergency service.

**Staff get one page, not a wiki.** In-app guides for moderators, reviewers and
admins live under Support/Staff guide, with the same text in `docs/`. The admin
overview carries a launch checklist driven by counts, not by a tick box someone
can forget.

**Support cases are platform-scoped, with an explicit campus filter.** They are
not a tenant model: a logged-out person has no tenant, and platform admins must
see every case. A university admin can only read and update a case whose
`universityId` matches their own; that check is in the server action, not only
in the UI.

## Pilot readiness — deployment approval without paid reviewers

**Approval cannot depend on a plan feature.** GitHub environment required
reviewers are not available on every repository plan, and an approval control
that silently disappears is worse than one that is absent. The deploy and the
two recovery workflows therefore carry an in-workflow gate: a repository
variable `DEPLOY_APPROVERS` lists the GitHub logins that may approve, the
workflow opens an issue with the environment, version, full commit and a
one-time code, and it waits up to 30 minutes for a comment containing the code
from one of those accounts. It fails closed when the allowlist is missing. A
required reviewer on the environment still works and is kept where the plan
provides it; the two controls are independent.

**The approval record is the log.** The approve step appends a
`<!-- deploy-log -->` comment with requester, commit, version, approver and
timestamp to the same issue. That is append-only from the workflow's point of
view, needs no write access to the repository, and sits next to GitHub's own
deployment history. A separate log file on `main` would need a bot commit on
every deploy and would trigger CI for a record.

**Only the built-in token, only issues.** The gate job has `issues: write`; every
job that touches production keeps `contents: read` and `actions: read`. No
third-party action is involved, so there is no supply-chain surface added to the
most sensitive workflow.

**Production gets its own Neon project and its own VAPID pair.** Neon documents a
project as fully isolated, with project-level history and network settings that
apply to all of its branches; a production branch inside the staging project
would share those settings and could be restored over staging. VAPID keys are
per environment because a subscription is bound to the key that created it;
sharing a pair lets one environment push to the other's users and makes rotation
a two-environment outage.

## Pilot readiness — metrics

**Capacity is shown where the decision is made.** The same band function drives
the admin overview card, the platform table and the weekly markdown, so a campus
admin and a platform admin cannot read different states from the same numbers.
Bands start warning at 75% rather than at the cap, because the useful action is
preparing the next cohort, not discovering the waitlist on launch day.

**The weekly report is counts in an artifact, not a dashboard screenshot.** It
runs read-only against production on a Monday morning, writes markdown and CSV,
and keeps them for 90 days. Nothing is emailed to students, and no per-person
row exists to leak.

## Pilot readiness — policy re-acceptance and retention

**Acceptance is per campus and per version.** `University.policyVersion` is the
current text; `User.consentPolicyVersion` is what the student accepted. The app
shell redirects once to `/policy/accept` when they differ, and the server action
records the version read from the database, not from the form. A campus can
amend its own terms without forcing a change on another campus, and a stale page
cannot record acceptance of an older text. The change is audited with the old
and new version only.

**The admin settings form no longer resets the policy version.** It previously
hard-coded `2026-01-01` on every save, which would have silently re-prompted
every student or skipped a real change. The field is now explicit and validated
as `YYYY-MM-DD`.

**Retention is written down with its gaps.** `docs/RETENTION.md` separates rows
enforced by code from rows that are still targets (expired sessions, consumed
email codes and signup drafts are not swept on a schedule). Naming the gap is
deliberate: a retention table that claims more than the code does is worse than
no table.

## Pilot readiness — one readiness command

**Readiness is a report, not a gate.** `npm run readiness` prints PASS, FAIL and
MANUAL rows: PASS is proven by a file, workflow, report or configured value;
MANUAL is an account, sign-off or resource no local script can prove. It exits
non-zero only on FAIL, so a missing secret in a developer shell does not look
like a broken build, while a missing control in the repository does. It reports
the deployment controls from the same helper the workflows use, so the report
cannot claim a gate that is not wired.

**The security review is consolidated in one page.** `docs/SECURITY-REVIEW.md`
points at the per-phase detail and names residual risks with their state. A
review that only lists controls reads as complete; the residual table is the
part a reviewer should argue with.

## Pre-pilot polish — the domain is configuration

**`APP_URL` is the only place a domain is written.** A fork, a staging host and
a custom domain must all deploy without editing code. Support addresses,
security.txt, the PWA manifest, the calendar UID suffix, VAPID's default
contact and the production readiness/smoke host all derive from `APP_URL`.
`PRODUCTION_DOMAIN` exists only for the one case derivation cannot cover: the
canonical host differing from `APP_URL`.

**`www` redirects belong at the edge.** `vercel.json` used to pin the host in a
redirect, which is exactly the hardcoding this work removes. The redirect is now
a registration/DNS step described in `docs/PRODUCTION.md`; the repository cannot
express a host it does not know.

**A scan test keeps it that way.** `tests/unit/domain-literals.test.ts` walks
app code, scripts, workflows, docs, legal content and discovery files and fails
on a production domain literal. Test fixtures and this decision log are excluded
because they describe history, not configuration.

## Pre-pilot polish — email budget and signup waves

**The email budget is counted, not estimated.** The free plan is per account,
so `EmailSendCounter` keeps one atomic row per UTC day and month and every
sender claims a slot before handing a message to Resend. The conditional
`ON CONFLICT ... WHERE count < limit` makes the last slot safe under concurrent
signups. Counters are in Postgres, not process memory: several instances share
one budget.

**Security mail is never blocked; verification mail pauses visibly.** Password
resets must work even after a busy day. Signup verification is refused before a
code is written, and the screen says so, because a code that was never sent is
worse than an honest pause. Non-critical mail (decisions, vouches, invites,
support confirmations) is dropped with a log line rather than queued; a queue
would only fail later and less predictably.

**One code per minute, and never two valid codes.** The resend cooldown is
enforced in `issueEmailCode` from the database, not only in the UI, and issuing
burns the previous unconsumed row.

**Invitations go out in waves.** `University.dailySignupCap` (default 40) is a
second cap inside the lifetime `signupCap`. When a wave fills, signup joins the
existing student waitlist with reason `daily_signup_cap`; the total cap still
applies first and both are enforced server-side.

## Pre-pilot polish — retention rides the existing daily purge

**No new schedule.** The daily account-purge endpoint already runs from the
existing scheduler; it now also calls `sweepRetention`, so there is one cron to
configure and one endpoint to monitor. Expired sessions, consumed email codes
(old than an hour; expired codes older than a day), expired signup drafts with
their private ID images, and support cases closed or resolved for 90 days are
removed in bounded batches.

**Open support cases are never swept.** "Resolved plus a review period" means
exactly that: an `OPEN` or `IN_PROGRESS` case stays however old, because an
unanswered student is not stale data.

**Idempotent and audited.** Each step is a delete keyed on time, so retries and
overlapping runs delete nothing twice. One `retention.swept` row with counts is
written only when something was removed, which keeps the audit log from
filling with no-op rows. `docs/RETENTION.md` now has no "not automated" rows
for these categories.
## Pre-pilot polish — admin second factor

**Admin surfaces fail closed on an unconfirmed second factor.** The check lives
in the two guards every admin page and action already calls, so new admin
routes inherit it: no MFA, redirect to enrolment. A session remembers when it
last passed a code (12 hours), and sensitive actions require it again within
10 minutes.

**TOTP is RFC 6238 by hand, not a new dependency.** The implementation is
tested against the RFC vectors, uses six digits / SHA-1 / 30 seconds, and
accepts one step of drift. The seed is AES-256-GCM sealed with a key derived
from AUTH_SECRET; rotating that secret means re-enrolment, which is documented.

**Recovery codes are hashes and single-use.** Ten are minted at confirmation
and shown once. Verification consumes one with a conditional update, so a
replay or race fails. Failed attempts are rate limited and audited.

**Sensitive actions get separate step-up.** Suspension, role changes, kill
switches and ID photo access call `requireStepUp`; the image route answers 403
with the verification path because a redirect inside an `<img>` is not a
useful UX or a control. The rest of the console does not require step-up on
every read, which would train admins to approve prompts.

**Break-glass only through the existing approval gate.** The staging
`admin-recovery.yml` workflow gains a `reset_mfa` input. When set it deletes
the TOTP row and recovery codes, revokes sessions and writes
`mfa.reset.break_glass` beside the existing recovery audit row. It never
creates accounts or resets passwords.

## Pre-pilot polish — rolling security.txt expiry

**`Expires` is one year from build time, not a hand-edited date.** The
security.txt route is generated at build, so deriving the expiry there means
every deploy renews it automatically and there is no calendar reminder to miss.
The unit test pins the date arithmetic and checks the served header is about a
year ahead.
## Pre-pilot polish — admin recovery in production

**Production recovery uses the same guarded workflow.** `admin-recovery.yml`
accepts `staging` or `production`; the recover job runs inside the selected
GitHub environment (so it only sees that environment's `DIRECT_URL`) and sits
behind the existing approval issue gate in addition to the typed confirmation.
The approval script takes `--action=recovery` so production recovery issues
are titled and logged as recovery, not deploy.

**Dry run before any write.** A `dry_run` input performs the same environment
and account checks and prints a summary without writing rows or audit entries.
The summary contains no email, reason, database URL or token.

**Rotating `AUTH_SECRET` remains a full re-enrolment event.** Production
recovery clears the stale TOTP rows after approval; all admins then enrol at
`/mfa/enrol`. The procedure is documented in `docs/MFA.md` and referenced from
`docs/PRODUCTION.md`.

## Fix Pack 3 — explicit signup flow state

**A signup draft carries its method and step explicitly.** `SignupDraft` gains
`requestId` and `step` (`METHOD`, the three proof steps, `ACCOUNT`,
`VERIFY_EMAIL`). A single pure guard table (`src/lib/domain/signup-flow.ts`)
decides every signup route: missing or expired drafts return to the method
choice with a notice, and incomplete proof returns to that method's own proof
page. The account step can never be redirected to `/email` by an ID-card or
vouch draft.

**The ID upload always binds the draft to the submitted university and
`ID_CARD`.** Previously an existing `STUDENT_EMAIL` draft survived an ID upload,
so the account guard bounced the student back to `/email` after HTTP 200. Switching
method keeps account details but clears proof from the previous method; the
upload now commits the new method before saving the image and performs a full
navigation to the account step.

**ID card is a primary choice, not a fallback.** The method screen presents ID
card and student email as equal cards without a “Fastest” label; the email step
states both options and offers a button to the ID path. This matters because many
Nigerian students cannot access the campus inbox issued to them.

## Fix Pack 3 — day-0 creation wait and empty states

**The wait is per university and computed from one pure helper.**
`University.newAccountWaitHours` defaults to 24, is editable from 0 to 72 by
university and platform admins with audit metadata, and
`University.exemptStaff` defaults true. Exemptions cover platform admins,
university admins, moderators, reviewers, officers, official-account staff and
accounts approved through ID-card or vouch reviewer verification. The server
guard runs before field validation and returns the exact local unlock time; the
new-account creation pages show the same banner instead of a form, and the
Create sheet disables the two locked options with the same copy.

**Empty campuses always offer a next step.** Communities hub, onboarding and
Events hub say “Be the first”; eligible accounts get Create community/event,
accounts still inside the wait get the unlock explanation, and filtered empty
searches keep “No communities match”. The Official channel already explains
what verified accounts will post.

## Fix Pack 3 — posting outcomes and idempotent retry

**Outbox cleanup is ordered for idempotent recovery.** After a successful post
the local and server drafts are cleared before the outbox row is removed, so a
crash or lost response retries the same key and finishes cleanup rather than
leaving a draft behind. The composer cancels its debounced savers and awaits
any in-flight keepalive draft PUT before enqueueing, preventing a blur-triggered
save from resurrecting the draft after the post. The server also clears the
draft on idempotent replays.

**Toasts are keyed by outbox item.** A later outcome replaces the earlier one
in place: “Posting…” becomes “Posted” (or “Queued” becomes “Posted” after
reconnect), and a failure shows a single actionable “Couldn’t post” toast with
Retry. 5xx and network failures mark the outbox item failed while preserving the
original idempotency key and payload.


## Fix Pack 3 — small functional bugs A–K

**Topic tags and hashtags have separate rules.** Campus question topics accept
spaces and common punctuation (`CSC 301`, `ENG-101`) while hashtag parsing stays
strict. Audience labels use one helper so cards, pickers, drafts, events and
announcements all read `Public · <University>`.

**Not-found pages share one presentation.** Root, admin and platform unknown
routes use the same `Page not found` title and heading, while hidden post
resources retain their non-leaking dedicated not-found page. Existing tests
that expected the old `404` heading were updated.

**The E2E server raises only the test rate-limit multiplier.** The suite logs
the same seeded accounts in repeatedly; `RATE_LIMIT_MULTIPLIER=10` applies only
to the local Playwright server process, while production keeps its real
per-IP and per-username login windows.

## Fix Pack 3 — SEO, health and zoom readiness

**Public metadata derives from `APP_URL`.** The sitemap lists only crawlable
landing/legal pages on the configured origin; robots.txt points to it; the
landing page has a canonical URL and root social image; event share cards print
the configured host instead of a hard-coded domain.

**Health probes are time-bounded.** Database liveness/schema/migration probes
resolve to their unavailable fallback after 2.5 seconds, so a hung connection
turns into the documented 503 before an external monitor times out.

**Controls grow with text scaling.** Buttons, inputs, selects and bottom-tab
items use minimum heights and padding instead of fixed heights, so labels are
not clipped at 200% text zoom.

## Fix Pack 3 — staging QA fixtures

**QA fixtures live only behind guarded manual staging workflows.** The
fixture and cleanup scripts refuse anything except `DEPLOY_ENVIRONMENT=staging`
and production markers, use deterministic `QA-`/`qa-`/`@qa.konnekt.test`
markers, and reuse the existing one-time-code approval issue gate
(`DEPLOY_APPROVERS`) plus `environment: staging`. Fixture creation is
idempotent, never creates a platform admin, never prints credentials/TOTP
secrets or emails, and sends no email; fixture accounts use synthetic addresses,
while staged app mail remains redirected by `EMAIL_REDIRECT_TO`. Cleanup removes
fixture-created and `QA-` titled rows, is idempotent, prints/audits counts only,
and preserves append-only audit history by retaining and reporting any fixture
user that has become an audit actor (or a fixture university that still has
other users). The approval script now accepts arbitrary actions so QA actions
are labelled instead of being logged as deploy/recovery.

## Fix Pack 3 — E2E deflake

**Transient dev-server restarts are absorbed by a local proxy.** Next dev
restarts its child when V8 heap usage passes 80% of the limit; the long suite
reaches that threshold and otherwise produced connection-refused/reset retry
flakes and occasional red runs. `scripts/e2e-server.ts` keeps Next on an
internal port and serves the public Playwright port through a retrying proxy:
reads and safe methods retry during the restart window, writes retry only on
`ECONNREFUSED` (never reached Next) so a processed write cannot duplicate.
Playwright retries remain enabled as a last resort, not the fix.
