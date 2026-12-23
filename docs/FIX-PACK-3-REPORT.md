# Fix Pack 3 report

Every numbered item records whether it reproduced before the fix, the evidence,
the fix and the regression test. Reproduction evidence comes from a clean
Playwright browser context against the local production-equivalent app with a
freshly reset E2E database, unless a section says otherwise.

## 1. ID-card signup path — reproduces: YES

**Evidence (before fix).**

- Clean context, `/signup/nova-university/email` → Gmail address → `Send my
  code`: the form stayed on `/email` with the error “Use your university email
  address, or verify with your ID card instead.” The ID-card alternative was a
  small text link below the form. The rejected Gmail attempt still left a
  `STUDENT_EMAIL` signup draft behind.
- Following that link to the ID page, uploading a matric number and image and
  submitting returned HTTP 200 from `POST /api/signup/id-card`, then the browser
  landed on `/email` again (the Playwright reproduction failed waiting for
  `/account`, with `navigated to .../signup/nova-university/email`). Root cause:
  the ID route reused any existing draft without switching its method to
  `ID_CARD`, so the account guard correctly saw an unverified student-email
  draft and sent it to `/email`.
- Clean context, going directly from method choice to ID card without an earlier
  email attempt reached `/account`; the failure depended on the stale
  `STUDENT_EMAIL` draft, which is why one-account QA hit it after trying Gmail.

**Fix.**

- `SignupDraft` now persists `requestId` and an explicit `step`
  (`METHOD`, `STUDENT_EMAIL`, `ID_CARD`, `VOUCH`, `ACCOUNT`, `VERIFY_EMAIL`).
  The additive migration is `20261220230000_signup_flow_state`.
- One pure guard table in `src/lib/domain/signup-flow.ts` decides every signup
  route. Account and email-confirmation pages redirect missing/expired drafts to
  the method choice with a friendly notice, and send an incomplete ID grant to
  the ID page, never to the email page.
- ID-card and vouch proof save the `ACCOUNT` step; student-email verification
  saves `ACCOUNT`; account details save `VERIFY_EMAIL`.
- ID-card upload now performs a full document navigation to the account step so
  an RSC cache cannot answer from a stale draft state.
- ID card is a full primary method card with no “Fastest” label on student
  email. The email step states “Use your university email, or choose ID card
  instead” and exposes a clear button to the ID path.
- Reviewer queue, private image storage and approval/rejection notifications
  were already present; the end-to-end flow below proves them together with the
  new step guards.

**Regression tests.** `tests/unit/signup-flow.test.ts` (guard table and step
transitions), `e2e/signup.spec.ts` (method choice → ID upload → refresh/back/
reopen → account email code → onboarding → waiting screen → reviewer approval →
first login; Gmail → ID path → completion).

## 2. Day-0 experience: 24-hour rule and empty campus — reproduces: YES

**Evidence (before fix).**

- Clean browser context with a freshly created student account (student-email
  signup, onboarding completed minutes earlier): `/communities/new` rendered the
  full form with no wait banner and its submit control enabled (recorded banner
  count `0`, disabled `false`). `POST /api/communities` then returned HTTP 403
  `{"error":"You can create a community once your account is a day old."}` only
  after submission.
- `/events/new` likewise rendered the form with no banner and an enabled submit
  control. `POST /api/events` returned HTTP 400 `{"error":"Choose an audience."}`
  because the 24-hour check runs after audience validation, so a new student
  gets an unrelated validation message before ever hearing about the wait.
- The Create sheet exposes “Start a community” and “Create an event” with no
  indication that they are locked for a new account. The rule is hard-coded in
  two service files (`accountAgeHours < 24`) with no per-university setting.
- Empty states: the onboarding communities step renders “No suggestions yet”
  (`src/components/student/onboarding-wizard.tsx`); the Events hub empty title
  is “No events yet” with no “Be the first” action (unit test
  `tests/unit/events-hub-empty.test.tsx` pins the old copy); the Communities hub
  title is “No communities to show” and its action link is not labelled “Create
  community”; the Official channel already explains what will appear.

**Fix.**

- Add `University.newAccountWaitHours` (default 24, range 0–72) and
  `University.exemptStaff` (default true) with an additive migration.
- Add one pure domain helper for the effective wait and exact unlock time,
  honouring platform admins and, when `exemptStaff` is true, university admins,
  moderators, reviewers, officers, official-account staff and accounts approved
  through reviewer verification.
- Show the waiting banner with the exact local time before the form on
  `/communities/new` and `/events/new` and disable the submit control; surface
  the same information in the Create sheet. Keep the server check as the
  authority and move it ahead of field validation.
- Let university admins and platform admins edit and audit the two settings.
  Update the admin onboarding checklist to prompt seeding content.
- Rework the empty states (Communities hub, onboarding communities step, Events
  hub, Official channel) to say “Be the first”, give a Create community/event
  action or the unlock explanation, and never leave a blank list.

**Regression tests (section 2).** `tests/unit/creation-wait.test.ts` (range,
exact timezone wording, 0-hour unlock, staff/reviewer exemption and the Create
sheet label), updated `tests/unit/events-hub-empty.test.tsx`, integration
`tests/integration/fp3-pr2-wait-and-idempotency.test.ts` (community/event
service guard before field validation, exemptions, 0-hour and aged accounts),
and Playwright `e2e/day0.spec.ts` (fresh signup sees the banner before the form,
API rejects with the same message, Create sheet disables both options; empty
Lakeside campus shows “Be the first”, Create community/event and the Official
channel explanation).

## 3. Failed posts, drafts and duplicates — reproduces: PARTIAL

**Evidence (before fix).**

- Clean browser context, `student@nova.edu.ng`, `/compose?type=post`, type a
  draft, click Post: `POST /api/posts` returned HTTP 201 and the post appeared,
  but two simultaneous toasts were recorded from the toast region:
  `Posting… It will appear at the top of Pulse.` and `1 queued post sent`.
  This reproduces the overlapping contradictory toast complaint.
- In this single successful run `/drafts` did not show the draft and reopening
  the composer did not restore it; however the composer has a race: clicking
  Post blurs the editor first, which starts a keepalive `PUT /api/drafts` while
  `postingRef` is still false, and the outbox flush later deletes the server
  draft. A late PUT can recreate the server draft after that delete. That
  matches the intermittent QA report, so the item is PARTIAL rather than NO.
- Retry idempotency: the server looks up `(idempotencyKey, authorId)` and
  handles `P2002`, and the outbox reuses its item id as the key on every flush.
  The remaining gaps are that the composer does not explicitly cancel/await the
  in-flight draft save before enqueueing, that outbox/draft deletion is spread
  across separate steps after success, and that the toast flow is contradictory.
  Regression tests will prove retry after timeout, after a 5xx whose side
  effect succeeded, and after offline→online never duplicates.

**Fix.**

- Make successful posting clear the local draft, server draft and outbox entry
  idempotently, including cancelling/awaiting an in-flight draft save so a late
  PUT cannot resurrect the draft.
- Keep the original idempotency key and client message id across every retry;
  add explicit idempotency tests for timeout, 5xx-with-success and
  offline→online.
- Emit one toast per outcome: replace the “Posting…” toast in place with
  “Posted” or update it when the outbox flushes, and show one actionable failure
  message.

**Regression tests (section 3).** Integration
`tests/integration/fp3-pr2-wait-and-idempotency.test.ts` replays the same
idempotency key three times (representing timeout, 5xx-with-success and
offline→online retries) and proves one post and one draft removal. Playwright
`e2e/drafts.spec.ts` (posting removes the draft everywhere) now forces the
blur-triggered draft save, asserts the draft does not return in `/drafts` or
when reopening the composer, and asserts a single toast outcome (“Posted”)
with no overlapping “queued post sent” toast.


## 4. Small functional bugs A–K

### A. Question topic tags reject ordinary campus text — reproduces: YES

**Evidence (before fix).** Clean browser context on `/compose?type=question`:
entering `CSC 301` as the topic and submitting the question navigated to Pulse,
where the queued post failed server validation ("That topic tag isn't valid.");
`normalizeTag` only allows `^[\p{L}\p{N}_]{1,50}$`, rejecting spaces, hyphens
and punctuation even though the field placeholder says `e.g. CSC 204`.

**Fix.** Topic tags get a separate `normalizeTopicTag` (letters, combining
marks, numbers, spaces, hyphens and common punctuation, trimmed/collapsed,
1–40 chars) with a helper hint in the composer; the service stores the cleaned
tag and keeps rejecting unsafe characters and overlong input. The composer
validates before queueing so an invalid tag shows an inline error immediately.
The hashtag normaliser stays strict.

**Regression tests.** Unit `tests/unit/posts.test.ts` covers `CSC 301`,
`ENG-101`, `Intro to Law`, emoji/XSS rejection, whitespace collapsing and the
40-character limit; Playwright `e2e/fixpack3.spec.ts` posts a question with a
spaced topic tag and sees it on the card.

### B. “Everyone at my university” inconsistent Public wording — reproduces: YES

**Evidence (before fix).** Clean browser context: the composer audience sheet
listed `Everyone at my university`; the events composer uses the same string,
while post cards/drafts show `Public` and event audience labels say
`Everyone at my university`.

**Fix.** One helper (`publicAudienceLabel`) renders `Public · <University name>`
(or `Public` when no name is available). Used by the post composer picker and
drafts, serialized post cards, event options, serialized event cards/details and
announcements; the picker keeps its explanatory sentence and `Whole university`
description.

**Regression tests.** Unit `tests/unit/audience.test.ts`/`tests/unit/posts.test.ts`
assert the shared label with and without a university name; Playwright
`e2e/fixpack3.spec.ts` opens the composer picker and asserts
`Public · Nova University`, and checks the Public label on the Events hub.

### C. Pulse ignores `?filter=` — reproduces: YES

**Evidence (before fix).** Clean browser context opening
`/pulse?filter=public` showed the active chip as `All` (the page always loaded
`getFeed(viewer, "all")` and initialised filter state to `all`).

**Fix.** `/pulse` reads `searchParams`, parses with `parseFeedFilter` (invalid
values fall back to `all`), loads the feed and trending tags for that filter,
and initialises the client filter and cache key from it.

**Regression tests.** Unit `tests/unit/feed-filter.test.ts` already pins parsing;
Playwright `e2e/fixpack3.spec.ts` checks `/pulse?filter=public` preselects the
Public chip and an invalid filter falls back to All.

### D. Session expiry says “just now” — reproduces: YES

**Evidence (before fix).** Clean browser context on `/settings/account` showed
`Active just now · expires just now` because `timeAgo(expiresAt)` rounds a
future timestamp to `just now` and the code strips “ ago”.

**Fix.** A pure `sessionActivityLabel` formats the last-seen time (`Active now`,
`Active 5m ago`, …) and a future expiry (`expires in 29 days`, `expires in 3h`,
`expires in under a minute`) or `expired`, with no date logic in the page.

**Regression tests.** Unit `tests/unit/session-display.test.ts`; Playwright
`e2e/fixpack3.spec.ts` asserts `/settings/account` no longer contains
`expires just now` and shows a real expiry.

### E. One-reply toggle stays under the open reply — reproduces: YES

**Evidence (before fix).** Clean browser context on a post, added a comment and
one reply; the parent showed the reply and still rendered `View 1 reply`, with
no `Hide replies` because the toggle only made sense for more than two replies.

**Fix.** Replies up to two are always expanded with no toggle; a third reply
adds `View N replies` / `Hide replies`, and the toggle disappears once
expanded logic no longer applies. Counts use the actual replies length.

**Regression tests.** Playwright `e2e/fixpack3.spec.ts` creates a comment with
one reply and asserts no reply toggle is present, then with three replies checks
`View 1 more reply`/`Hide replies`.

### F. Share profile copies without a toast — reproduces: YES

**Evidence (before fix).** Clean browser context on `/profile/me`: clicking
`Share profile` changed the button to `Link copied` and copied the URL, but no
toast or live-region confirmation appeared.

**Fix.** `ShareProfileButton` keeps Web Share when available, otherwise copies
and emits a toast `Link copied` via the shared toast provider.

**Regression tests.** Playwright `e2e/fixpack3.spec.ts` clicks Share profile
with Web Share unavailable and asserts the `Link copied` toast appears.

### G. `@username` missing in some people lists/chats — reproduces: PARTIAL

**Evidence (before fix).** Clean browser context: follow lists, people
suggestions, search, composer mention suggestions, DM inbox rows and request
rows already showed `@username`. Group conversation member details in
`conversation-info.tsx` showed only the display name and role, and notification
center rows showed `@username` only for message notifications. The staging
duplicate display-name account is handled by the QA fixture cleanup in §8.

**Fix.** Show `@username` beside display names in group conversation member
rows and group message sender labels; show actor `@username` on all notification
rows with an actor. Existing list/search/mention/DM/request surfaces keep their
usernames.

**Regression tests.** Playwright `e2e/fixpack3.spec.ts` opens the seeded CSC 204
group details and asserts a member's `@username` is visible, and checks a
non-message notification row.

### H. 404 pages have inconsistent titles/headings — reproduces: YES

**Evidence (before fix).** Clean browser context: `/definitely-not-a-real-page`
returned 404 with title `Konnekt — Your university, socially connected.` and an
`h1` of `404`; as a student `/admin` returned 404 with title
`University console · Konnekt` and no heading; `/platform` returned title
`Platform console · Konnekt` and no heading.

**Fix.** Add a shared `NotFoundView` and root `src/app/not-found.tsx` with
title/heading `Page not found`; add the same not-found to admin and platform
segments so hidden console routes use the same page. Hidden post resources keep
their existing non-leaking `/p/[id]` not-found behaviour.

**Regression tests.** Playwright `e2e/fixpack3.spec.ts` checks the unknown
route and student `/admin`/`/platform` all have title `Page not found · Konnekt`
and heading `Page not found`, and that `/p/<hidden>` still looks identical to a
missing post.

### I. Developer text on Inbox/Notifications/About/Appearance — reproduces: YES

**Evidence (before fix).** Clean browser context: Inbox showed `Live updates
are on polling; messages still arrive within 30 seconds.`; notification
settings showed `Push isn't configured on this deployment yet. In-app only.`;
About source had `0.1.0 · Phase 0`; Appearance showed `Surfaces are currently
solid. Glass is off because of Data saver, reduced transparency, a low-memory
device or an unsupported browser.`

**Fix.** Remove the Inbox polling note; remove the push-not-configured note;
show only the app name and human version (`Version 1.0`) on About; remove the
glass-surfaces paragraph and technical wording from Appearance.

**Regression tests.** Playwright `e2e/fixpack3.spec.ts` asserts those strings
are absent on `/inbox`, `/settings/notifications`, `/settings/about` and
`/settings/appearance` and the human version is present.

### J. Push prompts/controls shown when push is unconfigured — reproduces: PARTIAL

**Evidence (before fix).** Clean browser context: `/settings/notifications`
showed the push-not-configured note (the Enable push and test buttons were
already gated by `push.configured`); dispatching the post-follow event still
opened the `Get notified when it matters` push opt-in sheet even though
`/api/notifications/push` reports `configured: false`.

**Fix.** Pass `pushStatus(...).configured` from the shell layout to `PushOptIn`
and render nothing (and ignore opt-in events) when push is unconfigured. Hide
the whole “Push on this device” section when unconfigured, and hide the test
button for unsupported/denied/needs-install browsers. The server routes remain
the authority.

**Regression tests.** Playwright `e2e/fixpack3.spec.ts` loads notifications and
triggers the follow event without a push opt-in dialog or push section; unit
tests cover the gating in `tests/unit/push-capability.test.ts`.

### K. Appearance repeats the theme control — reproduces: YES

**Evidence (before fix).** Clean browser context on `/settings/appearance`
showed three theme preview cards followed by a second Light/Dark/System
segmented control.

**Fix.** Keep the three preview cards only; remove the duplicate
SegmentedControl.

**Regression tests.** Unit render test `tests/unit/appearance-settings.test.tsx`
asserts exactly one theme control per option and no segmented group; Playwright
`e2e/fixpack3.spec.ts` asserts the three theme buttons are the only theme
controls on the page.


## 5. SEO and public social metadata — reproduces: YES

**Evidence (before fix).** Clean browser context against the app: `/sitemap.xml`
returned 404; `/robots.txt` had no `Sitemap:` line; the landing page HTML had
no canonical link and no `og:image` despite declaring
`twitter:card=summary_large_image`; and the event share-card image source
hard-coded the `konnekt.app` domain text instead of the configured deployment
host.

**Fix.** Add `src/app/sitemap.ts` listing only the public landing and legal
paths from `APP_URL`, linked from `robots.txt` when an origin is configured.
Add a root `opengraph-image.tsx` (Konnekt brand, 1200×630) and give the landing
page a canonical URL and `og:url`. Public event pages keep their own
`opengraph-image.tsx`, which now prints the host from `APP_URL` (`siteHost`) and
uses the Konnekt green instead of a hard-coded domain and indigo.

**Regression tests.** Unit `tests/unit/site-seo.test.ts` (absolute sitemap URLs,
no app routes, robots sitemap + disallow, invalid APP_URL fallback) and
Playwright `e2e/fixpack3-ops.spec.ts` (sitemap, robots, landing canonical/OG,
landing and event image routes return PNG, event HTML has no `konnekt.app`).

## 6. Health checks can outlive their timeout — reproduces: YES

**Evidence (before fix).** The detailed and public health handlers awaited
every Prisma query directly. A database connection that accepted the query but
never answered left `/api/health` and `/api/health/public` hanging beyond the
10-second external-monitor timeout, instead of returning the documented 503.

**Fix.** Add `probeWithin` with a 2.5-second bound and use it for the liveness,
schema and migration probes in `/api/health` and the liveness probe in
`/api/health/public`. Timeouts fall back to the same unavailable payload as a
failed query (`503`, `Cache-Control: no-store`); the public payload stays
`{ status, buildId }` only.

**Regression tests.** Unit `tests/unit/health-probe.test.ts` (success, failure
and hanging-promise timeout with fake timers), existing
`tests/unit/health-migration.test.ts`, and Playwright
`e2e/fixpack3-ops.spec.ts` (public payload keys, no-store, detailed readiness
still 200 on a healthy database).

## 7. Text zoom and domain readiness — reproduces: YES

**Evidence (before fix).** Buttons and text inputs/selects used fixed
`h-11`/`h-12` boxes with no vertical padding; at 200% text scaling the label
line box exceeded the fixed height and clipped or overflowed. Bottom-tab
labels also used a fixed 14px line height inside a fixed bar. Separately, the
event share-card footer hard-coded `konnekt.app` (see §5), so a staging or
custom domain shared the wrong host name.

**Fix.** Convert the button size recipes, input, selects and bottom-tab items
to `min-h-*` with padding so controls grow with their text; let the bottom bar
grow with `min-h` and wrap labels with normal line height. The event share card
derives its host from `APP_URL` via `siteHost` and uses the Konnekt brand
colour.

**Regression tests.** Unit `tests/unit/text-zoom.test.ts` (no fixed button
height, minimum height + padding present), `tests/unit/site-seo.test.ts`
(site helpers), and Playwright `e2e/fixpack3-ops.spec.ts` (event share metadata
and image route use the deployment host, not `konnekt.app`).

## 8. Staging QA fixture workflows — reproduces: YES

**Evidence (before fix).** Clean profile and workflow inventory: staging had
bootstrap, announcement, deploy and verification workflows but no guarded
fixture creator or cleanup workflow. `scripts/staging-qa-fixtures.ts`,
`scripts/staging-qa-cleanup.ts` and their `workflow_dispatch` definitions did
not exist, so QA could not create labelled students A-D, the second Lakeside
university, staff roles including a TOTP university admin, communities,
ICT Office announcements, live/full-waitlist events and posts repeatably, nor
remove them with counts-only audited cleanup.

**Fix.** Add `scripts/staging-qa-lib.ts` with staging guards, idempotent
deterministic fixture upserts, argon2 password hashing from
`STAGING_QA_PASSWORD`, sealed MFA for `STAGING_QA_TOTP_SECRET`, idempotent
cleanup of fixture-created and `QA-` titled data, and counts-only audit rows
(`staging.qa_fixtures`, `staging.qa_cleanup`). No platform admin is created.
Fixture emails use synthetic `@qa.konnekt.test` addresses and no fixture run
sends mail; any mail triggered while using the accounts follows the staging
`EMAIL_REDIRECT_TO` safety net. Add manual workflows
`.github/workflows/staging-qa-fixtures.yml` and
`.github/workflows/staging-qa-cleanup.yml`, both hard-guarded to exact
`staging`, confirmation inputs, `environment: staging`, and the existing
one-time-code approval issue gate (`DEPLOY_APPROVERS`) extended to label
`qa-fixtures`/`qa-cleanup` actions. Document secrets and exact operator steps
in `docs/STAGING.md` §14.

**Regression tests.** Unit `tests/unit/staging-qa-workflows.test.ts` asserts
manual-only, staging guards, confirmation, approval gate, documented secrets
only and no platform admin; integration `tests/integration/staging-qa.test.ts`
asserts staging refusal, exact seeded/reused counts, no duplicate roles/content,
sealed TOTP, live/full-waitlist events, cleanup counts, second cleanup zero and
append-only counts-only audit metadata without secrets.

## 9. E2E flakes — reproduces: YES

**Evidence (before fix).** CI artifacts from the five green E2E runs before
this fix (`50923478346`, `50928138774`, `51151928576`, `51155997479`,
`51205894912`) each reported **1 flaky test** (retry passed), and earlier runs
failed outright (`50923935428`: 6 unexpected, `50912631909`: 1 unexpected,
`50914504661`: 1 unexpected; `51156034920`: 1 unexpected). The failure logs show Next dev logging “Server is approaching the
used memory threshold, restarting...” mid-suite, followed by
`ERR_CONNECTION_REFUSED`, `ERR_CONNECTION_RESET` or `ERR_EMPTY_RESPONSE` on
`page.goto`/`page.reload` in otherwise unrelated tests (Pulse filter, direct
message reload, event navigation, notifications).

**Fix.** `scripts/e2e-server.ts` now runs Next dev on the internal port and
puts a small proxy on the Playwright port. During a dev-server restart the
proxy waits and retries instead of surfacing the transient connection error;
safe reads retry, and writes retry only when the connection was refused (never
reached Next), so processed writes are not duplicated. Next keeps its raised
heap headroom. Also hardened the PR #100 `/events` navigation to retry only
transient reset/refused errors and wait for DOM instead of network idle.

**Regression evidence (after fix).** CI E2E run `51213715057` on PR #102
reported **88 expected, 0 unexpected, 0 flaky** through the proxy (compared
with 1 flaky in each of the five prior green runs). The suite remains enabled
with retries still available as a last resort; no tests were skipped or
weakened.

## 10. Verification and final status

**Clean gates.** Typecheck, lint, unit and integration, migrations, authority,
invariants, dead links, branding, no-mock-db, test floor, production security
invariants, dependency audit, Lighthouse, performance budgets, secret scan,
UI-only guard and Playwright E2E all passed on the PR branch runs used for
each merge. Final local checks after the last edit: `npx tsc --noEmit`,
`npx eslint` on changed files, `npm run check:links`, unit floor 1105 and
integration floor 197, with the E2E floor at 88.

**UI-agent handoffs.** No UI-agent-owned `ui/` branch was modified. The only
visual behaviour changes are the Fix Pack 3 functional fixes already recorded
above; no new routes were added, so `design/audit-routes.json` did not need a
new route entry.

**Unresolved external blocker.** Staging Deploy remains blocked outside this
codebase because the Vercel Production environment is missing the required
variable names `NOTIFICATION_DISPATCH_SECRET`, `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SENTRY_DSN`, `SENTRY_ENVIRONMENT`,
`SENTRY_INGEST_HOST` and `SECURITY_CONTACT_EMAIL`; the Deploy validation step
fails before touching Vercel. Add those names/values in Vercel Production and
the matching GitHub `staging` secrets, then rerun Deploy. `check:env -- staging`
and the staging DB consistency check passed.

**Exact operator steps for §8.** Run **Staging bootstrap** once, add
`STAGING_QA_PASSWORD` (12+ chars) and `STAGING_QA_TOTP_SECRET` (base32, 20+
bytes) to the GitHub `staging` environment, add `DEPLOY_APPROVERS` at repo
level if not already set, then dispatch **Staging QA fixtures** with
`environment=staging`, `confirm=fixtures` and approve the issue code. Run
**Staging QA cleanup** with `environment=staging`, `confirm=cleanup` and
approve its code after QA. Full details and the fixture inventory are in
`docs/STAGING.md` §14.

**Stop.** Fix Pack 3 is complete through §9; Campus Voice was not started.
Staging deployment confirmation remains pending the external environment
values above.
