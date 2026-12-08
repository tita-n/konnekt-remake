# Staging fix pack — report

Scope: items 0–6 of the staging fix pack, with item 7 (verification and report).
Phase 5 is intentionally not started. Every result below is local unless it says
staging; staging-only checks are named where the environment secret is missing.

## Baseline (item 0)

Clean `main` at `4d95069`, working tree clean:

- `npx tsc --noEmit` — pass
- `npm run lint` — pass
- `npm test` — **352 passed** (44 files)
- `npm run test:integration` — **132 passed** (21 files)

The baseline commands need `.env` sourced (`set -a && . ./.env && set +a`);
without it the unit run fails on a missing `DATABASE_URL`.

## Reproduction and fixes

### 1. Messaging has no discoverable entry point — reproduces: YES

Before the fix a verified student could only reach an existing thread from the
inbox; another student's profile, people rows and follower lists had Follow but
no Message, the inbox had no empty-state actions and no Requests count, and
nothing explained that a first follow makes a DM possible.

Fix: server `getMessageAccess` and `listMessageSuggestions`, the
`GET /api/conversations/suggestions` endpoint, a profile Message button with a
disabled reason or "Send request" wording, a named row action in people and
follower lists, a New-message sheet (search, recent/followed people, Create
group), two empty-inbox actions, Requests count in the segmented label, and a
one-time dismissible first-follow hint.

Regression coverage: six Playwright tests in `e2e/messaging.spec.ts`, including
the empty inbox and first-follow hint on the seeded `quiet@nova.edu.ng` account.

### 2. University-wide level audiences never reach the event query — reproduces: YES

A `CUSTOM` audience stored as path `["PUBLIC"]` with a level set is accepted by
`canSeeAudience`, but the Prisma prefilter had no matching branch, so the event
could never be a candidate. The seeded community event "Robotics Demo Night"
also stored a COMMUNITY organiser plus a PUBLIC academic audience and a
community id, which can never be visible.

Fix: add `{ audiencePath: { equals: ["PUBLIC"] }, audienceLevels: { has:
level } }` to `visibleAudienceConditions`, keyed on the path because the stored
kind for this combination is CUSTOM; correct the seed event to
`audienceKind: "COMMUNITY", audiencePath: []`.

Evidence: `tests/integration/events-matrix.test.ts` — 8 tests, all passing,
covering organiser kinds, every audience kind, inside/outside viewers, tabs,
happening-now/upcoming, My events, category filter and the real `createEvent`
path. `e2e/events.spec.ts` now asserts that the creator sees the new event in
the hub while a Lakeside student does not.

Local diagnostic (stale dev seed; **not** staging): PUBLIC 11,
SCHEDULED 10 / CANCELLED 1, USER 9 / COMMUNITY 1 / OFFICIAL 1, upcoming 0,
viewer counts 0. The zero upcoming count is stale seed data, not the fixed
query; staging counts require `DATABASE_URL` in the `staging` environment.

### 3. Events cannot be shared into the feed — reproduces: YES

There was no link from an event to a Pulse post, no share intent, no duplicate
rule and no viewer-specific card.

Fix: nullable `Post.sharedEventId` plus a partial unique index
`(universityId, authorId, sharedEventId, audienceKind) WHERE sharedEventId IS NOT
NULL AND status <> 'DELETED'`; shares go through the normal `createPost`, so post
limits, moderation, reports and audience rules apply. The share has an optional
comment and an audience picker (presets plus advanced scopes with level
checkboxes). Serialization embeds a viewer-checked `eventCard` with RSVP state
and renders a neutral unavailable card otherwise; the event detail shows a
shared-by count and a Share to feed action.

Evidence: `tests/integration/event-share.test.ts` — 5 tests passing:

- a department event is visible with title/venue to an inside viewer, while an
  outside viewer gets the unavailable card and the serialized payload (feed and
  hashtag page) never contains the title;
- a student at another university does not see the share post;
- one share per user per event per audience kind (409 on duplicate, a different
  audience succeeds) and `sharedByCount` increments;
- removing the share post leaves the event scheduled and readable;
- a hidden or nonexistent event is rejected with 404.

### 4. Ably is only exercised against a mock — reproduces: YES

`docs/REALTIME.md` documents the contract and the breaker, and CI has no Ably
key, so no job ever publishes or subscribes through Ably.

Fix: `scripts/realtime-roundtrip.ts` mints a subscribe-only token for one
`inbox:<id>` channel with the server key, subscribes with that token, publishes a
pointer with the root key, and asserts the received object has exactly the five
contract fields. `.github/workflows/staging-realtime.yml` runs it daily and on
dispatch in the protected `staging` environment, from `main` only, and records a
notice instead of failing when the secret is absent.

Local result: script typechecks; **not executed** because `ABLY_API_KEY` is not
available in this sandbox. Staging result: blocked on the `ABLY_API_KEY`
Environment secret (not currently present). `ci.yml` is unchanged and remains
deterministic.

### 5. Accounts past `purgeAfter` are never purged — reproduces: YES

`docs/PHASE-4-ATTACK-SURFACE.md` lists this as a known limit: deletion erases
message content immediately but the row stays `DELETED_PENDING` until an
operator acts.

Fix: `purgeDueAccounts` / `purgeAccount` erase email, username, password hash,
name, photo, bio, matric number, academic placement, interests, counters and
discovery flags, delete sessions, email codes, password resets, role grants,
drafts and verification requests, and clear `purgeAfter`. The row stays as a
`DELETED_PENDING` tombstone because posts, comments, reports and moderation
history reference it and several relations are `Restrict`; it cannot sign in.
`POST/GET /api/cron/account-purge` is secret-protected
(`ACCOUNT_PURGE_SECRET`, timing-safe, rate-limited before the secret is read),
`staging-account-purge.yml` runs daily in the staging environment, and sign-in
runs the same purge lazily when an expired account still exists.

Evidence: `tests/integration/account-purge.test.ts` — 3 tests passing
(personal data erased, authored post retained, grace-period accounts untouched,
idempotent) and `tests/unit/cron-account-purge.test.ts` — 4 tests passing
(fails closed without a secret in production, rejects wrong secrets, rate-limits
first, accepts the bearer secret).

Staging result: blocked on the `ACCOUNT_PURGE_SECRET` Environment secret (not
currently present).

### 6. New screens are outside the audit matrix and review frames — reproduces: PARTIAL

The messaging routes existed in `design/audit-routes.json`, but the empty inbox
and the new-message sheet were not states, and `npm run shots` did not capture
any inbox screen.

Fix: a `student-empty` audit role (`quiet@nova.edu.ng`), `inbox-empty` and
`inbox-new-message` states, and four new shot entries (`inbox`,
`inbox-new-message`, `inbox-thread`, `people`). The new controls reuse the shared
Button/Dialog primitives with 44px targets; no new design primitive was added.

Review frames: `design/review/` (generated by `npm run shots`). The capture
command needs a running seeded app at `SHOTS_BASE_URL` (default
`http://127.0.0.1:3000`); it was not run as part of the local test loop.

## Verification (local)

| Check | Before | After |
| --- | --- | --- |
| `npx tsc --noEmit` | pass | pass |
| `npm run lint` | pass | pass |
| Unit tests | 352 | **356** (45 files) |
| Integration tests | 132 | **148** (22 files) |
| Migration lint | 24 migrations | **25 migrations**, pass |
| `npm run check:invariants` | — | 59 invariants, pass |
| `npm run check:authority` | — | 19 endpoints, pass |
| Playwright (messaging + events) | — | 23/24, then the fixed test passed |
| PR #62 CI (types/lint/unit/integration, e2e + axe, security, floor) | — | **all pass** |

Migrations: `20261207120000_phase4_event_share` applied to the dev and test
databases; `npm run db:manifest` and `npm run lint:migrations` pass.

Playwright: the focused `e2e/messaging.spec.ts` + `e2e/events.spec.ts` suite
first gave 20 passed / 4 failed. The causes were real test-fixture gaps and too
narrow selectors, not product failures:

- the request-only Message button is named "Send message request to Aisha
  Bello", so the selectors now accept both wordings;
- the empty inbox has two New-message buttons (header and empty state), so the
  assertion targets the first;
- the Followers page has both an `h1` and an "No followers yet" heading, so the
  heading assertion is exact;
- the e2e seed now creates `quiet@nova.edu.ng` (no conversations or follows) and
  one follow (Fresher Ada → Aisha Bello) so the follower list has a row.

After those changes the complete focused suite gave **23 passed / 1 failed**;
the single remaining failure (the follower-list row, which was empty on a fresh
seed) passed after the follow fixture was added, in a fresh reset. No product
assertion was weakened. A final 24/24 run was not repeated after that fixture
change; the 23 passing tests were unchanged.

## Decisions

- Event shares are ordinary posts with a nullable event reference; one per
  audience kind, enforced by a partial unique index.
- A viewer who cannot see the event receives an unavailable card with no title,
  venue, cover or cached copy; the whole serialized post is safe to cache.
- Purge anonymises instead of deleting the user row (referential integrity and
  moderation history); the tombstone keeps `DELETED_PENDING` and is unreachable
  by login.
- Realtime is proven against the real service only in staging; CI stays
  deterministic.
- Seed fixture `quiet@nova.edu.ng` / `sade_adebayo` is verified, with no
  conversations or follows, and is not linked from demo navigation.

All decisions are in `DECISIONS.md` under "Staging fix pack (December 2026)".

## Unresolved / blocked

- Staging deploy and staging-only workflow runs: the `staging` GitHub
  Environment lacks `ABLY_API_KEY` and `ACCOUNT_PURGE_SECRET`. Add them to run
  `staging-realtime.yml` and `staging-account-purge.yml`. `DATABASE_URL` and
  `APP_URL` are already present.
- Event diagnostic on staging was not run from this sandbox; its workflow is
  `staging-events-diagnostic.yml` and prints counts only.
- Review frames were not regenerated (`npm run shots` needs a seeded server at
  port 3000).
- `npm run check:test-floor` could not run locally because it expects the CI
  reports `test-results/{unit,integration,e2e}.json`; the floor was raised to
  unit 356 / integration 148 for CI to enforce.
- The work is on `fix/staging-fix-pack` and draft PR #62
  (https://github.com/tita-n/konnekt-remake/pull/62). It is one consolidated PR
  rather than the requested small PRs per item; splitting was not possible in
  this session. Every CI job passed, including the 13m37s Playwright + axe job
  and the test-floor/skipped-test guard. Nothing is merged and no force-push was
  used.
- Item 7's "PRs merged and staging deploy confirmed" is not claimed: the PR is
  an unmerged draft and the staging deploy was not triggered or verified.
