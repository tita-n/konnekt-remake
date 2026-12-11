# Invariants and their tests

`ci/invariants.json` is the machine-readable source. `npm run check:invariants` fails CI if a file disappears or a named test no longer exists.

| Invariant | Test file | Named test(s) |
| --- | --- | --- |
| Tenant isolation | `tests/integration/tenant-isolation.test.ts` | `only returns rows for the bound university`; `cannot read another university's user even with the exact id`; `refuses a write that names another university` |
| Hidden and nonexistent responses are identical | `e2e/social.spec.ts` | `level and public posts reach exactly the right students` |
| Blocks are symmetric; mutes are private | `tests/unit/posts.test.ts` | `hides content in both directions when either side blocked`; `mutes only the muter's view and never hides the author from themselves` |
| Reposts cannot widen audience | `tests/unit/posts.test.ts` | `inherits the original audience on every repost`; `keeps a community repost out of every academic audience` |
| One plain repost per user and original | `tests/integration/reposts.test.ts` | `creates exactly one repost per user under concurrent requests and counts distinct users`; `undoes exactly once and is idempotent`; `reposting a repost targets the original`; `allows one quote per user/original and puts it in the feed`; `keeps plain reposts out of the feed and shows each original once`; `keeps the earliest duplicate, soft-deletes the rest and recomputes counters` |
| Reposting cannot bypass visibility or blocks | `tests/integration/reposts.test.ts` | `cannot repost what the viewer cannot see`; `cannot reach another tenant's post through the repost endpoint`; `cannot repost a blocked author's post`; `refuses to repost your own post` |
| Moderator removal keeps repost counters correct | `tests/integration/reposts.test.ts` | `decrements a plain repost counter without changing the community post count` |
| Drafts are versioned, idempotent and private | `tests/integration/drafts.test.ts` | `is idempotent per client draft id and increments the version`; `rejects a stale version and accepts a newer one`; `returns null for another account's draft and keeps tenants apart`; `purges drafts older than 30 days`; `caps a student at 20 drafts` |
| Draft writes collapse typing bursts and order by version | `tests/unit/drafts.test.ts` | `collapses a typing burst into one trailing write`; `rejects an older version`; `at the same version, the newer device time wins` |
| Local drafts survive reload and disappear on logout | `e2e/drafts.spec.ts` | `typing then reloading restores the draft`; `offline typing syncs when the connection returns`; `logout clears local drafts on a shared phone` |
| Role boundaries | `e2e/admin.spec.ts` | `reviewer cannot reach students or team management`; `student cannot reach either console`; `platform admin creates a space and sees the audit trail` |
| Private ID images require reviewer access | `e2e/admin.spec.ts` | `admin sees the queue and a private ID image` |
| Public share preview privacy | `e2e/privacy.spec.ts` | `public share preview reveals no author, counts or metadata` |
| Service worker never caches private data | `tests/unit/service-worker.test.ts` | `forces API responses to the network and every navigation is network-only` |
| Logout clears caches, IndexedDB and storage | `e2e/social.spec.ts` | `logout clears the cached feed, cookies and IndexedDB` |
| Offline outbox publishes exactly once | `e2e/social.spec.ts` | `offline outbox publishes once after reconnect` |
| Community names normalize and reserved names stay blocked | `tests/unit/communities.test.ts` | `normalizes lookalike names before uniqueness checks`; `reserves official, university and academic names` |
| Community visibility follows privacy, archived and suspended rules | `tests/unit/communities.test.ts` | `keeps REQUEST metadata visible while its content stays member-only`; `makes INVITE_ONLY indistinguishable from a missing community to outsiders`; `keeps archived communities readable by members only` |
| Community permissions and ownership are table-driven | `tests/unit/communities.test.ts` | `enforces owner, moderator and member actions with mute and upload rules`; `chooses a moderator first and never transfers to an inactive owner` |
| Community posts never widen into academic feeds | `tests/unit/communities.test.ts` | `keeps community posts out of academic feeds and honours access` |
| Community invites are hashed and single-purpose | `tests/unit/communities.test.ts` | `stores only a hash of a high-entropy invite token` |
| Community discovery and request joins are server-authorized | `tests/integration/communities.test.ts` | `keeps invite-only communities out of discovery for outsiders`; `keeps request joins pending until a moderator approves them`; `never exposes another university's communities through the tenant client` |
| Communities always retain at least one owner | `tests/integration/communities.test.ts` | `transfers ownership and protects the last owner from leaving`; `the database refuses to remove the last owner even outside the service` |
| Invite-only communities are indistinguishable from missing ones | `e2e/communities.spec.ts` | `invite-only communities are indistinguishable from missing ones for outsiders` |
| Read endpoints never depend on Redis | `tests/unit/rate-limit-policy.test.ts` | `keeps every read policy out of Redis` |

## Production hardening invariants

| Invariant | Automated check |
| --- | --- |
| Every required env variable fails closed when missing/malformed | `tests/unit/env-validation.test.ts` |
| Rate limit, storage, email and Turnstile never use fallbacks in production | `tests/unit/security-fallbacks.test.ts` |
| Session cookie is httpOnly, Secure, SameSite=Lax | `tests/unit/cookie-flags.test.ts`, plus deployed login in `scripts/smoke-staging.mjs` |
| No mock/in-memory/failover database | `scripts/check-no-mock-db.mjs` |
| Real production headers and route absence | `scripts/security-invariants.mjs` + `security/headers.snapshot.json` |
| Unreachable database fails closed | `scripts/security-invariants.mjs` |
| Demo seed refuses production | `tests/unit/part-a.test.ts` and `scripts/security-invariants.mjs` |
| Feed keeps its index scan at 1,000 posts | `tests/integration/feed-plan.test.ts` |
| E2E cannot touch the demo database | `tests/unit/e2e-guard.test.ts`, `e2e/isolation.spec.ts`, CI before/after checksum |
| Test count cannot silently drop | `ci/test-floor.json` + `scripts/check-test-floor.mjs` |
| Every production config problem is reported without printing a value | `tests/unit/part-a.test.ts` |
| Staging deploy targets the staging project's Production environment | `tests/unit/deploy-workflow.test.ts` |
| Staging bootstrap refuses production and is idempotent | `tests/integration/staging-bootstrap.test.ts` |
| UI-only branches cannot alter protected paths | `.github/ui-guard.json` + `scripts/check-ui-guard.mjs` |

### Phase 3 invariants

| Invariant | Test file | Named test(s) |
| --- | --- | --- |
| Hidden and nonexistent events are indistinguishable | `tests/integration/events.test.ts` | `gives hidden and nonexistent events the same response` |
| Event capacity never oversells and promotes exactly one waiter | `tests/integration/events.test.ts` | `never oversells under concurrent RSVPs and promotes exactly one waiter` |
| Attendance privacy holds in public previews | `tests/integration/events.test.ts` | `does not leak attendee identity when a student hides attendance` |
| Tickets are hashed, single-active and idempotent at check-in | `tests/integration/events.test.ts` | `issues a ticket once, revokes on regeneration and makes scans idempotent` |
| Public sharing requires an explicit toggle | `tests/integration/events.test.ts` | `returns no public preview until the organiser opts in` |
| Scheduled announcements publish exactly once | `tests/integration/events.test.ts` | `publishes a due announcement exactly once across repeated cron runs` |
| Event permissions and audiences are table-driven | `tests/unit/events.test.ts` | `gives the creator edit, staff and check-in rights only while bookable`; `never lets an organiser compose above their own path` |


## Stabilization follow-up invariants

| Invariant | Test file | Named test(s) |
| --- | --- | --- |
| Admin rank is strictly higher and tenant-scoped | `tests/unit/authority.test.ts` | `allows only strictly higher ranks`; `keeps university admins inside their tenant`; `does not let a university admin grant their own rank or platform admin` |
| Last active platform admin cannot be removed or suspended | `tests/integration/tenant-isolation.test.ts` | `refuses equal-rank changes and protects the last platform admin in the database` |
| Content limits are generous and multiplier-aware | `tests/unit/rate-limit-policy.test.ts` | `uses generous hourly and daily windows for posts, comments and reposts`; `multiplies staff content budgets without touching auth limits`; `honours the deployment multiplier in the allowed range` |
| Rate-limit multiplier stays inside 1 to 10 | `tests/unit/env-validation.test.ts` | `accepts a staging rate-limit multiplier only inside 1 to 10` |

### Phase 4 — people

| Invariant | Test file | Named test(s) |
| --- | --- | --- |
| Follow counters stay exact and blocks remove both directions | `tests/integration/follow.test.ts` | `creates exactly one pair under concurrent requests and keeps both counters exact`; `removes follows in both directions when either side blocks, and refuses new follows` |
| The Following chip narrows without widening visibility | `tests/integration/follow.test.ts` | `Following chip narrows to followed authors without widening their audience` |
| People discovery and search only return eligible students | `tests/integration/follow.test.ts` | `never returns self, blocked, dismissed, undiscoverable or another tenant in discovery`; `searches by name or username only among discoverable students in the university` |

### Audience scope and levels

| Invariant | Test file | Named test(s) |
| --- | --- | --- |
| The shared rule matches the pre-change visible set for every viewer and audience | `tests/integration/audience-differential.test.ts` | `posts match the pre-change rule for …`; `events match the pre-change rule for …` |
| Legacy `LEVEL` rows rewrite once to scope plus level and reruns are idempotent | `tests/integration/audience-differential.test.ts` | `rewrites a legacy LEVEL row once and is idempotent` |
| Level is evaluated at read time, so promotion closes old targets | `tests/unit/audience.test.ts` | `evaluates the level at read time, so promotion closes old targets` |
| A student's forged advanced request is 403, audited and writes nothing | `tests/integration/audience-permissions.test.ts` | `rejects a student's advanced request with 403 and audits it before any write` |
| Officers are assigned/removed with a reason and audited | `tests/integration/audience-permissions.test.ts` | `assigns and removes a scoped officer with an audit reason` |
| Officers reach only their node and descendants | `tests/integration/audience-permissions.test.ts` | `lets an officer target the college's 100 level and only those students see it` |
| Advanced targeting has a separate 10-per-day budget | `tests/integration/audience-permissions.test.ts` | `enforces the separate 10-per-day budget for broad officer posts` |

### Phase 4 — messaging

| Invariant | Test file | Named test(s) |
| --- | --- | --- |
| Messaging not-available responses are identical | `tests/integration/messaging.test.ts` | `gives every unauthorized caller the identical not-available response` |
| Message sequence stays unique and ordered under concurrency | `tests/integration/messaging.test.ts` | `keeps sequence numbers unique and ordered under concurrent sends and replays idempotently` |
| A group always keeps exactly one owner | `tests/integration/messaging.test.ts` | `creates a group with direct members and invites, and keeps exactly one owner` |
| Blocks hide DMs from both inboxes and recover on unblock | `tests/integration/messaging.test.ts` | `hides a blocked DM from both inboxes and recovers it when the block is removed` |
| Message reports store only the reported ids | `tests/integration/messaging.test.ts` | `stores only the reported message ids in a message report` |
| Deleted messages erase content and keep a tombstone | `tests/integration/messaging.test.ts` | `erases a deleted-for-everyone body and image while leaving a tombstone` |
| Removed members lose access to future messages | `tests/integration/messaging.test.ts` | `removes a member's access to future messages` |
| Realtime pointers contain no content and tokens are subscribe-only | `tests/unit/realtime.test.ts` | `rebuilds the payload from five fields and drops everything else`; `requests a subscribe-only token for the user's own channel`; `publishes only the safe pointer and reports HTTP failure` |
| Inbox sync fingerprint is stable until new mail arrives | `tests/integration/messaging.test.ts` | `returns a stable inbox fingerprint that changes on new mail` |
| Message reports show only reported messages plus bounded context | `tests/integration/messaging.test.ts` | `queues a message report, shows only its context, and removes on decision` |
| Account deletion erases authored messages | `tests/integration/messaging.test.ts` | `erases authored messages when the account is deleted` |
| Group read cursors are never exposed to peers | `tests/integration/messaging.test.ts` | `never exposes another member's read cursor in a group` |
| Messaging authorization is one decision, on start and continuation | `tests/integration/messaging-authorization.test.ts` | `delivers INBOX, REQUESTED or DENIED for each relationship and privacy setting`; `closes an existing conversation when the recipient switches to Nobody`; `lets a request recipient read the request but not reply until accepting`; `never opens an invited group until the invite is accepted` |
| The database refuses an active DM without approval | `tests/integration/messaging-authorization.test.ts` | `refuses an ACTIVE DM member without a recorded decision or acceptance`; `refuses a message from a non-member and from another university` |
| A client resumes from its stored seq without a gap | `tests/integration/messaging.test.ts` | `fills a client gap with messages after the stored seq` |
| Event shares never leak a narrower event | `tests/integration/event-share.test.ts` | `never leaks a narrower event to a viewer outside its audience`; `rejects sharing a hidden or nonexistent event` |
| Account purge erases identifying data and is idempotent | `tests/integration/account-purge.test.ts` | `erases personal data but keeps the tombstone and authored content`; `is idempotent` |

### Phase 5 — notifications

| Invariant | Test file | Named test(s) |
| --- | --- | --- |
| Notification categories and caps are table-driven | `tests/unit/notifications.test.ts` | `keeps moderation mandatory even when every switch is off`; `delivers critical announcements even when the announcement category is off`; `keeps audience posts in-app by default and pushes only per scope`; `gives direct messages the bigger budget and critical items no cap`; `caps mention recipients and aggregate pushes` |
| Push payloads carry no content without previews | `tests/unit/notifications.test.ts` | `carries only type, title, target and no preview by default`; `includes a preview only when the recipient enabled it` |
| Quiet hours follow the recipient timezone and exempt urgent items | `tests/unit/notifications.test.ts` | `handles a window that crosses midnight`; `uses the recipient's university timezone, not the server clock`; `exempts critical, moderation, replies and messages from quiet hours` |
| Notification delivery respects preferences, blocks and the mention cap | `tests/integration/notifications.test.ts` | `delivers a follow notification to the target only`; `honours a switched-off category and never writes a row`; `refuses to notify somebody who blocked the actor before delivery`; `caps mentions at ten recipients per post` |
| The dispatcher is idempotent and collapses per conversation | `tests/integration/notifications.test.ts` | `is idempotent when two dispatcher runs race on the same outbox row`; `collapses several messages in one conversation into one unread row`; `keeps rows inside their tenant and marks them read for the owner only` |
| Colour helpers never throw on invalid input | `tests/unit/color-hex.test.ts` | `rejects partial and non-hex strings`; `keeps defined output for an invalid accent`; `still computes real contrast for valid colours` |
| Rich text links only safe schemes and resolved mentions | `tests/unit/rich-text.test.tsx` | `links http and https URLs with safe external attributes`; `never links javascript:, data: or other schemes`; `links only a mention the server resolved`; `links a hashtag in-app` |
| Notification targets always resolve inside the app | `tests/unit/notification-targets.test.ts` | `maps every stored target type to an in-app route`; `never invents an external or protocol-relative link` |
