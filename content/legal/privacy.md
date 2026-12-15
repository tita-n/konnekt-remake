---
title: Privacy Policy
version: 2026-12-10
updated: 10 December 2026
---

# Privacy Policy

**Version 2026-12-10.** Konnekt handles personal data under the **Nigeria Data Protection Act 2023 (NDPA)**. This policy explains what we collect, why, who can see it and how to exercise your rights.

## 1. What we collect

- **Account details:** full name, username, email address, password hash, profile photo, bio and interests.
- **Student verification:** university, matric number, department, level, postgraduate status, and — only while a request is pending — a photo of your student ID or course registration slip.
- **Security data:** hashed IP addresses, browser user-agent, session timestamps, and records of sign-in and security actions.
- **Consent records:** the policy version you accepted and when.
- **Preferences:** visibility settings for your department and level, who can message you and read-receipt choices. Theme and Data saver choices stay on your device.
- **Messages:** the content of direct and group messages you send, the images you attach, delivery and read state, reactions and reports. Message content is visible to the people in that conversation and, only when a report is filed, to university moderators as described in section 6.

We do not collect your phone number, precise location, contacts, or advertising identifiers. We do not use third-party advertising trackers.

**Performance data.** In about one in four sessions we measure how fast pages and actions feel: TTFB, FCP, LCP, INP, CLS, tap-to-visible timings, a route *template* such as `/c/[slug]`, the connection class, the app build and whether the request was a cold start. The measurement is sent as aggregate histogram counts. We never store a user id, university name, IP address, session id, real URL, slug, query string or free text with it. It is skipped entirely in Data saver mode and while offline, and aggregate buckets are kept for 30 days.

## 2. Why we process it (lawful basis)

| Purpose | Data | Basis |
| --- | --- | --- |
| Create and secure your account | Account and security data | Contract |
| Confirm you are a student of your university | Matric number, ID image, academic details | Legitimate interest and consent |
| Show your profile to verified students at your university | Name, username, photo, bio, interests, department and level (as you allow) | Consent |
| Keep the service safe | Session and audit records | Legitimate interest; legal obligation |
| Measure and improve speed on real phones | Aggregated performance timings and connection class | Legitimate interest |

## 3. Who can see what

- Your profile is visible only to verified students of **your** university. There is no cross-university browsing.
- Your ID image is visible only to reviewers at your university, through short-lived signed links. It is deleted when your request is decided — approved or rejected.
- Konnekt staff may access account records to investigate abuse or honour legal requests. Access is logged.
- Service providers process data on our behalf under contract: Neon (database), Vercel (hosting), Cloudinary (image storage), Resend (email), Upstash (rate limiting), Cloudflare (bot protection) and Sentry (error monitoring). Some may process data outside Nigeria; transfers use appropriate safeguards.

We do not sell personal data.

## 4. How long we keep it

- Account and profile data: while your account exists, then 30 days after a deletion request.
- Pending ID images: until the request is decided; if a request is abandoned, the signup draft and image are deleted within 24 hours and by the nightly cleanup at the latest.
- Verification decision records (no image): up to 24 months for safety and audit.
- Email codes: 10 minutes, then expired; cleaned up in bulk.
- Sessions: until expiry or revocation, then retained briefly for security audit.
- Audit logs: up to 24 months, append-only, never editable.

## 5. Your rights

Under the NDPA you can ask to access, correct, export, restrict or delete your data, and to withdraw consent. In the app:

- **Export:** Settings → About → Export my data (JSON).
- **Correct:** Settings → Profile.
- **Delete:** Settings → Account (30-day grace period).
- **Privacy choices:** Settings → Privacy.

We respond to requests within the timelines required by law. If you believe we have mishandled your data, you can complain to the **Nigeria Data Protection Commission (NDPC)**.


## Notifications and Web Push

- **What we store.** In-app notifications for personal events (replies, mentions, new followers, messages, event reminders, community decisions and moderation outcomes) for up to 30 days. Announcements and grouped "new posts in your level or department" items are not stored per person; they are computed from the announcement or post counters when you open Konnekt.
- **Preferences.** Your notification category switches, audience-scope push switches, quiet hours, timezone and "Show previews" choice. Moderation and account notices cannot be switched off, and critical announcements are always delivered.
- **Push subscriptions.** If you enable push, your browser gives us a push endpoint and two encryption keys. We store a hash of the endpoint and the keys encrypted at rest with a server secret. We keep at most five devices per account. We remove the device subscription on logout, when the push service reports it is gone, or after repeated delivery failures.
- **What a push contains.** By default only a type, a short title such as "New message from Aisha" and the target id. Message, post and event text appears only if you switch on **Show previews**. Push payloads are encrypted in transit by the Web Push protocol and are not written to logs or audit records.
- **Quiet hours.** When enabled, non-urgent pushes are held and sent as one summary afterwards. Messages, replies, moderation and account notices ignore quiet hours.
- **Vendors.** Push uses the browser vendors' standard push services and VAPID. We do not use an advertising or analytics push vendor.

## 6. Security

Passwords use Argon2id. Sessions are stored as hashes in `httpOnly`, `Secure`, `SameSite=Lax` cookies with CSRF protection. All access is authorised server-side and tenant-scoped. Sensitive actions are rate-limited and recorded in an append-only audit log. We never log passwords, ID images or full IP addresses.

**Direct and group messages are not end-to-end encrypted.** They are stored on our servers so the people in the conversation can read them on any device, and private images are delivered through short-lived signed links after a membership check. Moderators do not have general access to conversations. If someone reports messages, the case shows only the reported messages plus up to ten messages of context before and after to university moderators and admins. Deleting your account erases the message bodies and images you authored and leaves a “Message deleted” tombstone for other members.

## 7. Children

Konnekt is not for anyone under 16. If we learn that a user is under 16, we will close the account and delete the data.

## 8. Changes

We version this policy. A new version is presented before it takes effect for material changes, and your acceptance is recorded.

## 9. Contact

Data protection officer: **privacy@<your-domain>**.
