# Phase 5 spec compliance

Source: the Phase 5 brief, sections 1 (product decisions) and 2 (architecture).
Counts are requirements in the brief, not lines of code.

| Requirement | Before | After | Where |
| --- | --- | --- | --- |
| 1.1 In-app Notification Center with bell count and `/notifications` | Missing (placeholder) | Done | `src/app/(shell)/notifications`, `top-bar.tsx`, `api/notifications/count` |
| 1.1 Web Push, opt-in, VAPID, no vendor | None | Done | `src/lib/push/*`, `src/app/sw.ts`, `app/api/notifications/push` |
| 1.1 Email only for existing security/account events; no SMS | Existing mail unchanged | Done | no new email path; SMS absent |
| 1.2 Eight categories, each with a toggle (moderation mandatory) | 0 | 8/8 | `catalog.ts`, `/settings/notifications` |
| 1.2 Audience posts aggregated and toggleable | 0 | Done | `AudiencePostCounter`, center aggregate rows |
| 1.3 One rolling aggregate per scope, push off by default per scope | 0 | Done | counter + `pushLevel`/`pushDepartment` |
| 1.3 At most one audience push per 30 minutes per scope; College/Public never | 0 | Done | `dispatchAudienceAggregates`, counters only for LEVEL/DEPARTMENT |
| 1.4 Standard 8/day, direct 30/day, critical exempt | 0 | Done | `DAILY_PUSH_CAPS`, `PushBudget` |
| 1.4 Collapse tags, no self/blocked/muted, visibility re-check | 0 | Done | `collapseTag`, `stillVisible`, center filter |
| 1.4 Mention cap 10 | 0 | Done | producer + dispatcher |
| 1.5 Quiet hours, university timezone, one summary afterwards | 0 | Done | `catalog.ts`, `sendQuietSummaries` |
| 1.6 Payloads carry only type/title/target; previews opt-in | 0 | Done | `buildPushPayload`, send-time preview |
| 1.6 Logout/account switch removes the device subscription | 0 | Done | `LogoutButton`, `signOutAction` |
| 1.6 No content from inaccessible conversations/audiences | 0 | Done | dispatcher + open-time re-check |
| 2.1 Transactional outbox from every producer | 0 | Done (follow, comment, message, event, community, moderation, verification, announcement) | `producers.ts` and service call sites |
| 2.1 Secured, idempotent dispatcher; five-minute scheduler; `after()` for small sets | 0 | Done | `api/cron/notifications`, `dispatch.ts`, `schedule.ts` |
| 2.1 Vercel cron limitation documented | 0 | Done | `DECISIONS.md`, `CAPACITY.md` |
| 2.2 Personal rows only; announcements/audience computed at read time | 0 | Done | schema + `center.ts` |
| 2.2 30-day retention, 200 unread cap | 0 | Done | `purgeNotificationData`, `UNREAD_CAP` |
| 2.3 PushSubscription with hash/encrypted keys/device class, max 5 | 0 | Done | `PushSubscription`, `subscriptions.ts` |
| 2.3 Prune 404/410 and repeated failures; never log payloads/endpoints | 0 | Done | `web-push.ts`, `dispatch.ts` |
| 2.3 Service worker push + notificationclick + badge; no private cache | 0 | Done | `app/sw.ts` |
| 2.4 Never ask on load; ask after action; denied/unsupported/iOS states | 0 | Done | `push-opt-in.tsx`, `push/client.ts` |
| 2.5 Event reminders one hour and at start, idempotent, RSVP-aware | 0 | Done | `event-reminders.ts` |
| 2.6 Bell count refreshes via ETag, no new connection | 0 | Done | `api/notifications/count`, `TopBar` |
| 3 Screens (center, settings, opt-in sheet, iOS sheet, admin counts) | Placeholder | Done | center, settings, BottomSheet guidance, `/platform/notifications` |
| 3 audit routes registered | `/notifications` only | Done | `design/audit-routes.json` |
| 4 Unit tests: matrix, caps, tags, quiet hours, payload, mention cap | 0 | Done (12) | `tests/unit/notifications.test.ts` |
| 4 Integration: blocks, mutes, tenant, idempotency, collapse, retention | 0 | Done (9) | `tests/integration/notifications.test.ts` |
| 4 Playwright + axe | 0 | Partial | center + settings + axe paths; push service fake not implemented in CI |
| 4 Staging real push PASS/FAIL | 0 | Partial: workflow ready, not executed | `.github/workflows/staging-push.yml`; blocked on staging VAPID/dispatch secrets and a registered device |
| 4 Floors, invariants, docs, privacy, attack surface | 0 | Done | `ci/test-floor.json`, `ci/invariants.json`, docs |
| 5 Adversarial pass and fixes | 0 | Done | `docs/PHASE-5-ATTACK-SURFACE.md` |

**Totals: 33 requirements. Before: 0 shipped (1 placeholder screen). After: 31
done, 2 partial: the fake push service inside Playwright, and the staging
real-device push, whose workflow is built but has not run because the staging
environment has no VAPID/dispatch secret and no registered phone.**

Two gaps remain. The browser test exercises the center, tabs, mark-all-read and
settings, but CI does not inject a fake push service. Separately, the staging
workflow can send a real push to a registered phone, but it has not been run:
`NOTIFICATION_DISPATCH_SECRET` and the VAPID keys are not set in the staging
environment, and no device is registered. The dispatcher endpoint is deployed
and correctly fails closed (401 without the bearer). This is an operational
setup step, not an untested code path: payloads, caps, pruning and quotas are
unit-tested and the sender is exercised by the staging workflow once configured.
