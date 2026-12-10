# Phase 5 attack surface — notifications

Reviewed 10 December 2026. Each line names an attacker, the hole that was found
or ruled out, and the control that now holds. Automated coverage is in
`tests/unit/notifications.test.ts` and `tests/integration/notifications.test.ts`.

| Actor / attempt | Result | Control |
| --- | --- | --- |
| A student tries to read another student's notifications | Blocked | Every center, count, mark-read, dismiss and mute query is filtered by `userId` **and** by the tenant client. The routes take ids only from an authenticated session; there is no endpoint that accepts another user id. |
| A student forges a notification id into `markReadAction`/`dismissAction` | No effect | Updates use `updateMany({ id, userId })`; a foreign id touches zero rows. |
| A blocked user follows/mentions the victim and waits for the queued item | No row | The dispatcher re-loads blocks both ways and mutes at send time; the center filters again at open time (`hides an existing row at open time once the actor is blocked`). |
| A muted author's reply | No row / no push | The recipient's mute set is checked in `stillVisible` before the row and before the push. |
| A removed community member receives a role or post notification | No row | Community rows re-check `canViewCommunityContent`; membership outcomes and invites are the only exception, and they check the community still exists. |
| A student outside an announcement's audience | No row, no push | In-app announcements use `visibleAnnouncementFilter`; broadcast push uses `canSeeAudience` per recipient. |
| Another university's user | Nothing | Every model is in the tenant client; the dispatcher enumerates universities with `platformDb` and then binds one tenant. Cross-tenant dedupe keys are not addressable through any route. |
| A suspended or deleted account | No notification, no push | Recipient loading requires `VERIFIED`/`ALUMNI`; sessions for suspended users are revoked independently. |
| A stale device subscription on a logged-out phone | Pruned or unreachable | Logout unsubscribes the browser and deletes the account's subscriptions server-side; 404/410 prunes the row; five failures stop further sends. |
| A forged subscription endpoint aimed at an internal host | Rejected | `validPushEndpoint` requires HTTPS and an allowlisted push-service host; keys and length are validated; max five devices per account, replacing the oldest. |
| A stolen database dump | Keys unreadable | Subscription keys are AES-256-GCM encrypted with a key derived from `AUTH_SECRET`; the endpoint is stored as a hash for identity. |
| Push payload inspection on a lock screen | No content by default | The payload builder omits previews unless the recipient enabled them; previews are loaded from the target at send time, never stored in the outbox. |
| A forged dispatcher call | 401 | Constant-time SHA-256 comparison of `NOTIFICATION_DISPATCH_SECRET`; the endpoint fails closed in production when the secret is missing; it is IP rate-limited. |
| A forged staging test-push | 404/401 | Requires both the dispatcher bearer and `PUSH_TEST_ALLOWED=1`; the target must be a platform admin; it is staging-only. |
| A mention storm on one post | Capped | At most ten recipients per mention event, enforced in the producer and again in the dispatcher. |
| A notification click with a poisoned URL | Ignored | The service worker accepts only same-origin rooted paths and falls back to `/notifications`; the app re-authorizes the target on navigation. |
| Reading a pushed URL after losing access | Normal 404 | Every target route re-checks access; the center also hides the row at open time. |
| Log/audit leakage of message or endpoint data | None | The dispatcher logs only aggregate counts; it never logs payloads, endpoints or keys. Audit rows for preferences and test pushes contain booleans and counts only. |
| A quiet-hours bypass by saving a zero-length window | Reset | `saveNotificationPreferences` rejects a start equal to end and restores the default window. |
| Turning off moderation or critical announcements | Refused | The mandatory-category table is shared by settings and dispatcher; critical announcements bypass the category switch only on the critical path. |

## Residual risks

- A push service can observe delivery timing and the endpoint; payloads remain
  encrypted and content-free by default.
- The broadcast announcement loop expands up to 5,000 recipients per run with a
  1,000-row pagination; a very large announcement may need more than one
  scheduler run, and the next run resumes from a new outbox row only if the
  first was not marked done. It is marked done after the five pages, so a
  university above 5,000 verified students would need pagination state before
  broad announcement push is relied on.
- `web-push` is a maintained library, not a vendor; a protocol change still
  requires a dependency update.
