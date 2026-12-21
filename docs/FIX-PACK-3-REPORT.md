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
