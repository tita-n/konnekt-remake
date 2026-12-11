# Fix pack 2 report

Every item records whether it reproduced before the fix, the evidence, the fix
and the regression test. Counts are from the real test databases; no mock data
was added.

## 1. Message requests can be bypassed — reproduces: YES

**Evidence.** The normal entry paths (profile, people rows, follower lists, the
new message sheet and `POST /api/conversations`) all called
`findOrCreateDm`. That function evaluated the recipient's `whoCanMessage`,
follow and block state **only when creating** a conversation. Two gaps
followed:

1. An existing pair was returned without re-evaluating the policy. A recipient
   who accepted a request and later switched to `NOBODY`, or changed
   `FOLLOWING`, could still receive messages from the sender through
   `POST /api/conversations/[id]/messages`.
2. `getConversationMessages` allowed `INVITED` group members to read the group
   thread before accepting, so a group invite was a live conversation rather
   than a request.

A declined pair also reopened silently: `findOrCreateDm` returned the existing
conversation id and the sender could keep writing into a thread the recipient
had already declined.

**Fix.**

- One decision, `canStartOrContinueConversation` in
  `src/lib/domain/messaging-authorization.ts`, evaluated on creation **and on
  every send**. `NOBODY` and a no-longer-following `FOLLOWING` recipient close
  an existing conversation.
- Existing `DECLINED` pairs either start a fresh request (when policy allows)
  or are refused; a stale `REQUESTED` row becomes `ACTIVE` only when policy now
  allows the inbox.
- `REQUESTED` direct-message recipients can read the request but cannot reply
  until accepting. `INVITED` group members cannot read until they join.
- `ConversationMember.contactApprovedAt` records the policy decision or the
  explicit acceptance. Two database triggers refuse a DM member row that is
  `ACTIVE` without it, and refuse a message from a non-active member, from
  another university, or into a declined/left/removed DM.
- `scripts/repair-conversation-authorization.mjs` (`npm run
  repair:messaging-auth`) reports and repairs historical bypasses; it is
  idempotent, prints counts only, and leaves pairs with a follow, an acceptance
  audit or a recipient reply untouched.
- Every entry path is enumerated in `docs/MESSAGING-AUTHORIZATION.md`. A scan
  test fails CI if any file outside the messaging service creates a
  conversation, membership or message.

**Regression tests.**

- `tests/unit/messaging-authorization.test.ts` — generated matrix over four
  relationships × three privacy settings × seven membership states × five
  account statuses, plus blocks and an inactive sender.
- `tests/integration/messaging-authorization.test.ts` — each entry path against
  real rows, continuation after a privacy change, request-before-accept,
  invited-group read denial, direct group add versus invite, idempotent replay
  and both database triggers.
- `tests/unit/messaging-boundary.test.ts` — the write-boundary scan.
- `e2e/messaging.spec.ts` — a closed inbox refuses the profile button and
  `POST /api/conversations`, with no conversation created.

## 2A. Invalid hex colour crashes the admin form — reproduces: YES

**Evidence.** `hexToRgb` and the contrast helpers threw on a partial value, so
typing `#` or `#12` into the accent field surfaced the app error screen while
the form was still being edited. The create-university form used a raw
`pattern` and only validated on submit.

**Fix.** `src/lib/domain/color.ts` now exposes a total `normalizeHex` and
non-throwing `contrastRatio`/`readableOn` helpers; `accentCssVars` falls back
instead of throwing. The settings form validates as you type, debounces the
preview, keeps the last valid accent and shows inline help. The create form
uses the same normaliser. `src/app/error.tsx` and `src/app/global-error.tsx`
give both render failures a branded recovery path.

**Regression tests.** `tests/unit/color-hex.test.ts` (invalid, shorthand,
contrast) and `tests/unit/error-boundary.test.tsx` (fallback UI and reset).

## 2B. Direct-message requests are unnamed — reproduces: YES

**Evidence.** A request row rendered the generic name "Direct message" because
the list query kept the counterpart out of the member payload while the request
was pending. Inbox rows also showed only the display name, so two students with
the same name were indistinguishable. The notification for a request was
suppressed after the PR1 read-rule change because the dispatcher only delivered
to `ACTIVE` members.

**Fix.** DM list/header queries include `REQUESTED`, `INVITED` and `DECLINED`
counterparts; the row and thread subtitle show `@username`; the notification
centre shows the counterpart handle for message rows; the dispatcher delivers
`MESSAGE_REQUEST` to `REQUESTED` recipients. Groups still show active members
only.

**Regression tests.** Covered by the existing messaging integration suite plus
the request/read tests in `tests/integration/messaging-authorization.test.ts`.

## 2C. Inbox review — reproduces: PARTIAL

**Evidence.** Seeded review of Chats and Requests at 390 px and desktop showed
the following. Fixed: request rows named the sender, request rows kept the first
message readable, and the two-pane desktop layout already existed with a
`Most recent conversation` preview. Still missing: the list always showed the
last message body even when the recipient had turned notification previews off.

**Fix.** In Chats, an incoming body is now replaced by "New message" (or
"Photo") when previews are off; the sender's own last line and system lines are
unchanged. Requests keep the preview because it is needed to accept, decline or
block. Tabs, empty states for both boxes, pinned, muted and `99+` unread
behaviour were reviewed and left unchanged.

**Regression tests.** The existing messaging integration suite reads the
Requests and Chats lists; the preview-policy path is exercised by the inbox E2E
suite.

## 2D. Mentions are not linked consistently — reproduces: YES

**Evidence.** Post bodies, comments, group messages and profile bios each had
their own renderer. Some linked every `@word` whether or not the account
existed, some rendered raw HTML, and none linked a URL safely. A mention could
therefore point at a misspelled or blocked account, and a post could not contain
a clickable link.

**Fix.** One `RichText` component renders URLs (http/https/www only), hashtags
and server-resolved mentions in posts, comments, replies, group messages and
bios. `syncMentions` excludes self, blocked and muted users and re-resolves on
edit; `loadMentionMap` batches each page. `MentionSourceType.BIO` plus
`syncBioMentions` backfill bio mentions idempotently. Unknown schemes, lookalike
markup and unresolvable handles stay text.

**Regression tests.** `tests/unit/rich-text.test.tsx` (schemes, mentions,
hashtags, XSS), `tests/integration/mentions.test.ts` (sync, edit, bio backfill,
ranking).

## 2E. Mention autocomplete — reproduces: PARTIAL

**Evidence.** The composer only recognised a mention after a space and refreshed
on every keypress. There was no ranking, no keyboard selection and no request
budget; a typo still looked like a mention.

**Fix.** `MentionTextarea` debounces 150 ms, ranks mutual follows, follows, same
department and level, followers, then others, caps at eight, requires one
character and supports arrow keys, Enter and Escape. The search route keeps its
existing memory-only limiter; no new policy was added. It is used by the
composer, comments, group chat and bio.

**Regression tests.** The ranking case in `tests/integration/mentions.test.ts`
and the resolver cases in `tests/unit/rich-text.test.tsx`.

## 2F. Notification links are imprecise — reproduces: PARTIAL

**Evidence.** Post and conversation links worked, but a comment reply opened the
post without scrolling to the comment, a request notification was filtered out
for a `REQUESTED` recipient, and a removed target opened a generic 404. Opening
the target directly (not through the centre) left the notification unread.

**Fix.** Notifications carry an exact `targetUrl` (comment replies include
`#comment-<id>`). Both the centre and push open
`/notifications/open/<notification id>`, which marks the row read and either
redirects or renders a friendly "This is no longer available" screen. The
comment anchor is highlighted with `:target`, reduced-motion safe. Opening a
post, conversation, event, community, profile or announcement directly also
marks related rows read via `markTargetNotificationsRead`. Request rows are
visible to `REQUESTED` recipients.

**Regression tests.** `tests/unit/notification-targets.test.ts` covers the
resolver table; the dispatcher and visibility suite runs in
`tests/integration/notifications.test.ts`.

## 2G. Dead links — reproduces: NO (audit tooling gap: YES)

**Evidence.** The first static pass flagged `/platform/waitlist/export`, but the
handler already existed with a platform-admin guard and an export audit; the
pass had only mapped `page.tsx` and ignored `route.ts`. No dead page link was
confirmed. `docs/UI-AUDIT-RELAY.md` did contain a stale claim that `/people`
never paints, which stopped being true once discovery used a memory-only
policy.

**Fix.** The audit now includes route handlers, reports 218 routes and no dead
literal links, and fails CI (`npm run check:links`). The audit note was
corrected. A role-aware Playwright crawler requests the rendered internal links
on eight student screens with a bounded HEAD crawl.

**Regression tests.** `scripts/audit-dead-links.mjs` in the quality job and
`e2e/dead-links.spec.ts`.

## 3. Notifications and scheduling

Notification rows are read on tap, on push and on direct navigation; the table
of target types is `hrefFor` in `src/lib/notifications/center.ts`. Comments
scroll and highlight. Unavailable targets still mark the row read and explain
why. Announcements and audience aggregates keep their own hrefs.

Scheduling moved to one daily GitHub schedule plus an external five-minute
cron. Setup, secret names, rollback and the monthly minute table are in
`docs/SCHEDULER.md`. Scheduled GitHub usage drops from roughly 2,160 to 30
billed minutes per month.

## Pull requests and merges

| PR | Branch | Scope | Merge commit |
| --- | --- | --- | --- |
| #72 | `fix/messaging-authorization` | item 1 and repair | `7629b11` |
| #73 | `fix/hex-inbox-mentions-richtext` | 2A–2F | `d2ad072` |
| #74 | `fix/dead-links-audit` | 2G and link guards | `a26906e` |
| #75 | `chore/external-scheduler` | section 3 scheduling | `fe2b918` |

Every PR was green before its normal merge; no force-push and no Dependabot PR
was merged. The scheduler PR merged first because it was independent and green
while the E2E jobs for #73/#74 were still running; the application changes did
not depend on it.

## Messaging matrix and repair

`canStartOrContinueConversation` was exercised over four relationships, three
privacy settings, seven membership states and five account statuses, plus
blocks and an inactive sender. All 25 enumerated entry paths are listed in
`docs/MESSAGING-AUTHORIZATION.md`; the write-boundary scan fails if a path
outside the messaging service writes a conversation, member or message.

The repair ran against `konnekt_dev` with these counts:

```json
{ "scanned": 2, "candidates": 0, "repaired": 0, "skippedFollow": 0,
  "skippedAccepted": 0, "skippedReplied": 1 }
```

No active conversation met the conservative bypass conditions, so nothing was
moved to `REQUESTED`. The report prints counts only.

## Notification targets

| Target | Destination |
| --- | --- |
| Post | `/p/<post id>` |
| Comment reply or comment mention | `/p/<post id>#comment-<comment id>` |
| Profile | `/profile/<user id>` |
| Conversation | `/inbox/<conversation id>` |
| Event | `/events/<event id>` |
| Community | `/c/<slug>` |
| Announcement | `/official/a/<announcement id>` |
| Audience aggregate | `/pulse?filter=level` or `?filter=department` |
| Unknown or unavailable | friendly unavailable screen; row still marked read |

Personal rows open `/notifications/open/<notification id>`, which marks the row
read, checks current visibility and redirects. Push uses the same route.
Opening a post, conversation, event, community, profile or announcement
directly marks related unread rows.

## Dead-link findings

- No dead page link was confirmed. The first audit pass flagged
  `/platform/waitlist/export` because it only mapped `page.tsx`; the guarded
  route handler already existed. The audit now maps `route.ts` too and reports
  218 routes with no dead literal links.
- `docs/UI-AUDIT-RELAY.md` had a stale `/people` claim; corrected.
- CI now runs the static audit and a bounded role-aware crawler.

## Scheduler setup and minutes

`docs/SCHEDULER.md` has the full steps. In short: create a five-minute `POST`
job at the staging host for `/api/cron/notifications` with
`Authorization: Bearer $NOTIFICATION_DISPATCH_SECRET`; optionally add
`/api/cron/announcements`. The daily GitHub workflow calls notifications,
announcements and account purge once. Scheduled GitHub minutes fall from about
2,160 to 30 per month; external calls are free at the documented providers.

## Test counts and CI

| Check | Before | After |
| --- | ---: | ---: |
| Unit | 372 | 944 |
| Integration | 158 | 172 |
| E2E | 69 | 70 |
| Invariants | 67 | 70 |

Final local runs: typecheck and lint clean, `check:invariants` 70 named tests,
`check:links` 218 routes, Playwright messaging 11 passed, dead-link crawl passed.
All four PRs passed the full CI matrix (types/lint/unit/integration, E2E,
Lighthouse, security, performance, dependency audit, floors). Staging deploy
after the application merge succeeded; the later deploy runs are listed in
GitHub Actions.

## Extra decisions

Recorded in `DECISIONS.md`: total hex parsing with last-valid accent, explicit
server-resolved mentions and safe URL schemes, inbox previews following the
notification preference, one notification resolver route, and external
five-minute scheduling with a daily GitHub fallback.

## Unresolved

- The external cron account/job itself must be created in the hosting dashboard;
  no account was created from this sandbox.
- The staging `NOTIFICATION_DISPATCH_SECRET`, `ANNOUNCEMENT_CRON_SECRET` and
  `ACCOUNT_PURGE_SECRET` must exist in GitHub and Vercel before the external
  scheduler can run; absent secrets make the workflows skip with a notice.
- Real-device push delivery still needs a configured VAPID pair and a dispatcher
  run against staging; that was not available here.
- The crawler checks rendered links on the seeded student role only; admin and
  platform screens are covered by the static route audit, not the live crawl.

**STOP.** Fix Pack 2 is complete; no Campus Voice or new phase was started.
