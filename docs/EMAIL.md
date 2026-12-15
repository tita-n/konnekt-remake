# Email budget and signup waves

Transactional email runs on a free plan: roughly **100 messages per day** and
**3,000 per month**, per account. That budget is shared by every campus, so a
single busy launch day could otherwise burn it and silently break password
resets. This page is the operator guide.

## Limits

| Setting | Default | Meaning |
| --- | --- | --- |
| `EMAIL_DAILY_BUDGET` | `90` | Messages allowed per UTC day. Stay under the provider's 100. |
| `EMAIL_MONTHLY_BUDGET` | `2700` | Messages allowed per UTC month. Stay under the provider's 3,000. |
| `University.dailySignupCap` | `40` | New accounts per campus per UTC day (editable in `/platform/universities/<id>`). |
| Resend cooldown | 60 seconds | One code per address and purpose per minute. |

Both budgets can be lowered without a deploy of new code; set the variable and
restart/redeploy. Counters live in `EmailSendCounter`, one row per scope
(`day`/`month`) and UTC window.

## What happens when a window is spent

| Mail | Behaviour |
| --- | --- |
| Password reset / security | **Always sent.** It is counted but never refused. |
| Signup or student-email verification | Refused before a code is stored. The signup screens say "Verification emails are paused until tomorrow" and keep the draft for 24 hours. |
| Verification decision, vouch request, staff invite, support confirmation | Dropped with a log line. Nothing is queued; re-send after the window resets if it still matters. |

The outbox used by local development and tests still captures dropped mail so
flows remain debuggable. Production has no queue by design: a queue that grows
past the daily limit only moves the failure.

## Resend policy

`issueEmailCode` looks at the newest unconsumed code for the address and
purpose. Inside 60 seconds it returns the remaining wait instead of sending.
Outside it, the old code is burned and exactly one new code can verify — two
valid codes never coexist.

## Signup waves

`University.signupCap` is the lifetime pilot cap (verified plus pending).
`dailySignupCap` is the wave size. When a wave is full, `completeSignup` adds the
address to the same student waitlist with reason `daily_signup_cap` and shows a
waitlist message; the campus can raise or lower the wave at any time. Both caps
are enforced server-side, so a queued form cannot slip past them.

## Where to look

`/platform/pilot` shows today's and this month's usage with the same
comfortable/watch/tight/full bands as campus capacity, plus each campus's
`today / dailyCap`. The capacity card is the place to check before sending the
next invitation wave.

## If the budget is exhausted mid-day

1. Do not raise the provider limit without checking the plan; overage can pause
   sending entirely.
2. Decide whether today's remaining invitations can wait until 00:00 UTC.
3. Security mail continues; tell support that signup verification is paused, not
   broken.
4. If this happens often, move the sending domain to a paid plan or split
   non-critical mail to a separate provider — not a second free account, which
   only hides the shared limit.
