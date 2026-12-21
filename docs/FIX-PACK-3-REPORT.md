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
