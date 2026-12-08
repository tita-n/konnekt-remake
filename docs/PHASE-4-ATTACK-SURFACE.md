# Phase 4 attack surface — People and Messaging

Scope: every Phase 4 handler under `src/app/api/follow`, `src/app/api/people`,
`src/app/api/conversations`, `src/app/api/messages`, `src/app/api/message-reports`,
`src/app/api/inbox`, `src/app/api/realtime` and the moderation console at
`/admin/message-reports`, plus the Phase 4 UI routes under `/inbox`.

Legend: **S** verified student, **M** university moderator/admin, **P** platform
admin, **–** logged out. Every endpoint resolves the session and tenant first;
an unknown, foreign or hidden id is indistinguishable from a missing one.

## Endpoint, permission and test table

| Endpoint | Method | Who | Permission / limit | Primary tests |
| --- | --- | --- | --- | --- |
| `/api/follow` | POST | S | Own follow only; 100/day, 20/day under 24h; blocks remove both directions; own tenant | integration follow concurrency/block |
| `/api/people/discover` | GET | S | Discoverable, verified, same university, not self/blocked/dismissed | integration discovery |
| `/api/people/search` | GET | S | 2-char minimum; same eligibility as discovery; 120/minute | integration search |
| `/api/people/dismiss` | POST | S | Own dismissal only | integration discovery |
| `/api/conversations` | GET | S | Own `ACTIVE` memberships; blocked DM pairs filtered from both inboxes | integration inbox/block |
| `/api/conversations` | POST | S | `whoCanMessage`, block and follow gates; 20 new/day (5 under 24h); group 5/day, ≤50 members | integration first-contact/group |
| `/api/conversations/[id]` | GET | S | `ACTIVE` member only; newest-first cursor or `afterSeq` gap fill; hidden = missing; group peers' read cursors zero | integration not-available matrix, gap fill, group receipts |
| `/api/conversations/[id]` | PATCH | S | Own member flags; group rename/photo requires role permission | service; UI e2e |
| `/api/conversations/[id]/messages` | POST | S | `ACTIVE` member; 20/min, 600/h, 3,000/day; idempotent `clientMessageId`; duplicate-spam and strike budget; 2s per-sender pace in groups over 10 active members | integration concurrency/idempotency/cooldown |
| `/api/conversations/[id]/read` | POST | S | Own read cursor only; monotonic; never before acceptance; never exposed to group peers | service; UI poll; integration group receipts |
| `/api/conversations/[id]/requests` | POST | S | Recipient/member only; accept/decline/block audited; block symmetric | integration first-contact |
| `/api/conversations/[id]/members` | GET/POST/DELETE | S | Group role table; direct add only with a follow, else invite; owner transfer | integration group owner |
| `/api/conversations/[id]/leave` | POST | S | Member only; last owner must transfer first | integration owner guard |
| `/api/conversations/[id]/search` | GET | S | `ACTIVE` member; last 1,000 messages; hidden/deleted excluded | service |
| `/api/conversations/[id]/photo` | GET/POST | S | Member to read; `SET_PHOTO` to write; private signed delivery | service |
| `/api/messages/[id]` | PATCH | S | Sender only, one-hour window, text only | unit edit rules; UI e2e |
| `/api/messages/[id]` | DELETE | S | Own message; `scope=all` also requires sender or group moderator role; erases body/media | integration tombstone; UI e2e |
| `/api/messages/[id]/reactions` | POST | S | `ACTIVE` member; six fixed emoji; 120/minute | service; UI |
| `/api/messages/[id]/media` | GET | S | `ACTIVE` member at read time; 120s signed URL | service |
| `/api/messages/upload` | POST | S | 20/hour; type/size sniffed; private store only | service |
| `/api/message-reports` | POST | S | Member; reported ids must belong to the conversation; 20/day; own messages refused | integration report context |
| `/api/inbox/sync` | GET | S | Own inboxes; ETag/304; 240/minute in-memory | integration fingerprint |
| `/api/realtime/token` | GET | S | 15-minute subscribe-only token (max 1 hour) on own `inbox:<id>`; 30/hour | unit capability/TTL |
| `/admin/message-reports` | GET/POST | M | Same university; reported messages + 10 either side only; reason ≥8 chars; audit | integration moderation |

## Adversarial pass

| Attack | Result |
| --- | --- |
| Guess a conversation/message id from another university | Tenant client returns nothing; `not_available` is identical to a missing row. Integration not-available matrix covers read/send/members/leave/media/report. |
| Removed member keeps using a cached page or socket pointer | Every API call re-resolves `ACTIVE` membership; the pointer only triggers that call. Removal test. |
| Read another member's media by URL | Media route checks membership on every request and redirects to a 120-second signed URL. |
| Report a message from a different conversation | `reportMessages` requires every id to belong to the named conversation; mismatch is `not_available`. |
| Use a moderator account to read the whole conversation | `getMessageReportDetail` selects only `messageIds` plus ten messages either side, with a hard 21-row cap. No conversation-wide query. |
| Forge a group role in the browser | Roles are read from `ConversationMember`; UI hides controls but the server re-checks the permission table. |
| Replay an outbox send | `clientMessageId` unique per sender/conversation; replay returns the original message. |
| Spam reactions/messages | Sliding windows plus duplicate-message and strike-halved budgets. |
| Get a publish-capable Ably token | Token request asks for `subscribe` on one channel; root key never leaves the server; TTL cannot exceed one hour. |
| Use realtime to bypass polling | Events are five fields; `safePointer` rebuilds the object and a unit test asserts no content key survives. |
| Infer who read a group message | Group headers serialize every other member's `lastReadSeq` as zero; only the viewer's own cursor is returned. |
| Flood a large group | The server rechecks active member count and rejects a second message from one sender within two seconds. |
| Lose a message when a pointer is missed | The client resumes from its stored `(conversationId, seq)` cursor with `?afterSeq=`, so a gap is filled from the authenticated API. |
| Keep a free-plan connection open in the background | The client closes the gateway after 60 seconds hidden or idle and reconnects on interaction; polling covers the gap. |
| Inject content into audit logs | Message reports record ids/reason/count only; moderation actions record the moderator reason, never message text. |
| Cross-tenant moderation | `assertModerator` is role + same-university scoped; the tenant client is bound to the moderator's university. |

## Spec compliance

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| One-way follow graph with counts | `Follow`, counters, skipDuplicates/deleteMany | integration follow |
| Blocks remove follows and DMs both ways | `toggleBlock`, inbox filter | integration follow/block |
| Discovery and search privacy | `User.discoverable` + exclusions | integration discovery/search |
| Requests before first-contact DM | `ConversationMember.REQUESTED`, accept/decline/block | integration + e2e requests |
| Ordered, idempotent messages | `lastSeq` transaction + `clientMessageId` | integration concurrency |
| Read state only after acceptance | `markRead` member state guard | service |
| Edit window, two delete meanings, reactions | domain rules + `MessageHide`/`deletedForAll` | unit + integration + e2e |
| Groups with owner/admin/member | role table + DB trigger | integration owner guard |
| Private message/group images | private store + membership-checked delivery | service |
| Rate limits and abuse budgets | messaging policies + strike multiplier | unit policy |
| Realtime pointer only, polling fallback | gateway, token, sync ETag, breaker; socket only while inbox/thread is visible and active | unit realtime + lifecycle + integration sync |
| No feed gateway traffic | Pulse keeps the ETag/304 poll with 45s base, visibility/focus gating and adaptive backoff | unit feed-poll + `docs/CAPACITY.md` |
| Gap-free ordered messages | `(conversationId, seq)` keys, stored lastSeq, `afterSeq`, gap detection, `clientMessageId` matching | unit sequence sync + integration afterSeq |
| Large-group pacing and no group receipts | 2s server cooldown over 10 members; group peers' read cursors zero | integration cooldown/receipts |
| Report review without conversation access | `/admin/message-reports` bounded context | integration moderation |
| Export and deletion | export includes authored messages, memberships and reports; deletion erases authored bodies/media at request time and keeps the 30-day pending record | integration deletion test |
| UI with shared primitives and 44px targets | inbox/thread/details built from `Button`, `Dialog`, `Avatar`, `TextField`, `SegmentedControl` | e2e axe + audit routes |
| No mock data or placeholder screens | seed uses real tables; pages call real services | seed + e2e |

## Known limits

- Account deletion erases message content immediately and keeps a
  `DELETED_PENDING` tombstone. After the 30-day grace period the identity fields
  and auth artefacts are purged by `account-purge.ts`, called by a daily staging
  workflow and lazily at sign-in; the row itself remains because authored posts
  and moderation history reference it.
- Realtime Ably push is exercised at the unit/contract layer in CI (no Ably key)
  and against the real service by `staging-realtime.yml` when `ABLY_API_KEY` is
  present in the staging environment.
- The UI audit relay is only triggered for `ui/**` branches; Phase 4 validation
  used the audit route list plus Playwright axe scans.
