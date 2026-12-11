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
