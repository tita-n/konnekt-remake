# Messaging authorization

Every way a conversation can be started, joined, read or written is listed
here. They all call one decision, `canStartOrContinueConversation` in
`src/lib/domain/messaging-authorization.ts`. The service layer
(`src/lib/services/messaging.ts`) is the only code that writes
`Conversation`, `ConversationMember` or `Message`; a scan test
(`tests/unit/messaging-boundary.test.ts`) fails CI otherwise. Two audited
exceptions edit existing messages rather than create conversations:
`message-moderation.ts` (moderator removal) and `verification.ts` (account
deletion).

## Entry paths

| # | Entry path | Code | Decision / guard |
| --- | --- | --- | --- |
| 1 | Profile Message button | `src/components/messaging/message-button.tsx` → `POST /api/conversations` | `getMessageAccess` + `findOrCreateDm` |
| 2 | Profile Message button when closed | same, disabled with the server label | `getMessageAccess` |
| 3 | People rows | `people-explorer.tsx` → `MessageIconButton` | same POST |
| 4 | Followers list | `follow-list.tsx` → `MessageIconButton` | same POST |
| 5 | Following list | `follow-list.tsx` → `MessageIconButton` | same POST |
| 6 | New message sheet, recent/following suggestions | `start-conversation.tsx` → `POST /api/conversations` | same POST |
| 7 | New message sheet, search result | `start-conversation.tsx` → `POST /api/conversations` | same POST |
| 8 | Create group | `POST /api/conversations` `type: GROUP` → `createGroup` | follows either way ⇒ ADD, otherwise INVITED |
| 9 | Add group members | `POST /api/conversations/[id]/members` → `addGroupMembers` | follows either way ⇒ ADD, otherwise INVITED |
| 10 | Group invite acceptance | `POST /api/conversations/[id]/requests` `invite: true` → `acceptGroupInvite` | INVITED only; sets `contactApprovedAt` |
| 11 | Direct URL `/inbox/[id]` | `getConversationMessages` | ACTIVE, or REQUESTED for a DM request; only ACTIVE for a group |
| 12 | Conversation API | `GET /api/conversations/[id]` | same |
| 13 | Send message | `POST /api/conversations/[id]/messages` → `sendMessage` | ACTIVE membership **and** the current DM policy |
| 14 | Idempotent resend | same route, same `clientMessageId` | returns the original row; never a new write |
| 15 | Accept a request | `POST .../requests` `action: accept` | REQUESTED only; sets `contactApprovedAt` |
| 16 | Decline a request | same, `action: decline` | REQUESTED/INVITED only |
| 17 | Block the sender | same, `action: block` | REQUESTED/INVITED only |
| 18 | Inbox list and Requests tab | `GET /api/conversations?box=` → `listConversations` | membership state; blocked DMs filtered |
| 19 | Inbox ETag sync | `GET /api/inbox/sync` | membership state; pointers contain no content |
| 20 | Realtime pointer | `pointerRecipients` | active members only |
| 21 | Group info / member list | `GET /api/conversations/[id]/members` | ACTIVE group member |
| 22 | Read receipts | `POST /api/conversations/[id]/read` | ACTIVE member |
| 23 | Message reactions / edit / delete / search / report | `messages/*`, `conversations/[id]/search` | ACTIVE member |
| 24 | Notification deep link | `/inbox/[id]` | same read rule; unavailable targets degrade |
| 25 | Share/quote | no messaging path exists; shares link events/posts only | no conversation write |

## The table

`canStartOrContinueConversation` is generated from these rules:

| Condition | Outcome |
| --- | --- |
| Self | DENIED |
| Block in either direction | DENIED |
| Sender not VERIFIED/ALUMNI | DENIED |
| Recipient not VERIFIED/ALUMNI | DENIED |
| Recipient `whoCanMessage = NOBODY` | DENIED |
| `FOLLOWING` and the recipient does not follow the sender | DENIED |
| Existing recipient row `DECLINED` / `LEFT` / `REMOVED` | DENIED |
| Existing recipient row `ACTIVE`, or the recipient follows the sender | ACTIVE (INBOX) |
| `EVERYONE` first contact | REQUESTED |

The same function is evaluated on **every send**, not only at creation, so a
recipient who switches to `NOBODY` or `FOLLOWING` closes an existing
conversation instead of leaving it open.

## Database guard

The migration `20261211100000_messaging_authorization_guard` adds
`ConversationMember.contactApprovedAt` and two triggers:

- `conversation_member_dm_approval` refuses a DM member row in `ACTIVE` with
  no recorded policy decision or acceptance.
- `message_sender_must_be_active` refuses a `Message` from a non-ACTIVE member,
  from another university, or into a DM the counterpart declined, left or was
  removed from.

Existing ACTIVE rows were backfilled once. The idempotent repair script
`scripts/repair-conversation-authorization.mjs` reports and repairs DM pairs
that became ACTIVE with no acceptance audit, no follow in either direction and
no reply from the recipient.
