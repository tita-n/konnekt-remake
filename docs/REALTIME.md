# Realtime and polling

Messaging uses **pointer-only push with an always-available polling fallback**.
Neither transport carries message content.

## Contract

A realtime event is exactly:

```json
{ "type": "message", "conversationId": "cuid", "seq": 12, "sentAt": "ISO", "hint": "m" }
```

`type` is `message`, `read`, `request` or `conversation`; `hint` is a single
letter and is sender-agnostic. There is no body, name, image URL, unread count
or token in the payload. `safePointer()` re-builds every outbound object from
those five fields, so extra properties cannot leak.

On receipt the client fetches the authenticated conversation page and inbox
sync. Authorisation is re-checked by that request; a pointer to a conversation
the user has since left yields the same `not_available` 404 as any other
non-member. Clients key messages by `(conversationId, seq)`, keep their last
seq, and resume with `?afterSeq=`. A pointer more than one seq ahead of the
stored cursor is a gap; the afterSeq loop fills every missing seq. Optimistic
rows are matched by `clientMessageId`.

## Channels and tokens

- Channel: `inbox:<userId>`. One channel per user, not per conversation.
- `GET /api/realtime/token` returns a 15-minute Ably token (never more than
  one hour) with `capability = {"inbox:<userId>": ["subscribe"]}` and
  `clientId = userId`.
  It cannot publish, cannot read message history, and cannot see another user's
  channel.
- The Ably root key stays server-side. It is used only by the publish path and
  to mint tokens.
- The endpoint is session-gated, rate-limited (30/hour per user) and refuses
  suspended, deleted and setup-incomplete accounts.

When the transport is unconfigured, the breaker is open, or Ably refuses, the
endpoint still answers `200 { "mode": "polling" }`. Clients must treat that as a
normal state, not an error.

## Circuit breaker

`src/lib/realtime/gateway.ts` opens after three consecutive transport failures
for 30 seconds. While open, token requests return polling mode and publishes are
skipped. One success closes it. Publishes run in `after()` on the send route, so
a transport failure can never fail a message that is already committed, and
`Promise.all` fan-out is bounded by the conversation's active member count.

## Polling

`GET /api/inbox/sync` returns both inboxes and a 24-character version hash, plus
`unread`. Send it back as `?cursor=` or `If-None-Match`; unchanged inboxes get
`304` with no body. A quiet poll is two indexed queries.

Client cadence: the socket is connected only while `/inbox` or a thread is open.
It is closed after 60 seconds hidden or without interaction and reconnects on
the next visible interaction. Polling remains the safety net: immediate sync on
foreground, every 5s in an open thread, every 30s on the inbox, and nothing
while the tab is hidden. See `docs/CAPACITY.md` for the invocation math.

## Pulse feed poll (not a gateway subscription)

Feed viewers never connect to Ably. The **New posts** pill keeps its
authenticated `GET /api/feed/new` ETag/304 check: 45-second base cadence only
while the feed is visible and focused, stopped in Data saver and offline, with
exponential backoff to five minutes after failures. Authorization is still
rechecked server-side before any post is shared.

## Failure modes

| Failure | Behaviour |
| --- | --- |
| `REALTIME_MODE=polling` | No token; sync loop only. |
| `REALTIME_MODE=ably`, no key | Production refuses to boot; dev/test falls back to polling. |
| Ably token call fails | One failure recorded, response is polling. |
| Three publish failures | Breaker open 30s; clients already on polling. |
| Ably over free message allowance | Ably throttles to 1,600 messages/hour; the breaker will open on errors and polling covers delivery. |
| Recipient offline | Ably drops the pointer; the next sync returns the message. |

## Manual steps (operator)

1. Create an Ably app and a key with **publish** and **token** capabilities.
2. Set `REALTIME_MODE=ably` and `ABLY_API_KEY=<key name>:<secret>` in the
   deployment environment. Never set an `NEXT_PUBLIC_` variant.
3. Run `npm run check:env -- production` before deploying.
4. Verify `GET /api/realtime/token` returns `mode: "ably"` and a token, and that
   the browser connects to `inbox:<id>` only.
5. To disable push without a deploy, set `REALTIME_MODE=polling` and redeploy.
6. Run **Actions → Staging realtime round trip** once `ABLY_API_KEY` is set. It
   mints a subscribe-only token, subscribes to a throwaway `inbox:` channel,
   publishes a pointer with the root key and verifies the five-field payload.

Free-package headroom and the math for the 5,000-student target are in
`docs/CAPACITY.md`.
