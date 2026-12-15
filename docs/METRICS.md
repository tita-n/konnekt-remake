# Pilot metrics

Two surfaces read the same aggregation: `/platform/pilot` for a platform admin,
and a weekly GitHub workflow for the record. Both count, never list. No name,
email, matric number, post body or message text leaves Postgres.

## What is measured

| Signal | Definition | Why it matters in a pilot |
| --- | --- | --- |
| Verified students | `User.status = VERIFIED` per campus | The real size of the pilot, not signups. |
| Pending verification | `User.status = PENDING` | Queue depth; a rising number is a staffing problem first. |
| Capacity used | Verified + pending, against `University.signupCap` | The exact basis of the signup cap, so the dashboard cannot disagree with the gate. |
| New signups (7d) | Users created in the last 7 days | Whether an invite wave landed. |
| Approved (7d) | `verifiedAt` in the last 7 days | Reviewer throughput. |
| Active (7d) | `lastActiveAt` in the last 7 days | Whether the campus came back after the launch week. |
| Posts / comments (7d) | Rows created in the last 7 days, excluding removed content | Supply. A campus with signups but no posts is a read-only audience. |
| Open reports | `Report.status = PENDING` | Moderation backlog. |
| Signups today | Users created since 00:00 UTC, against `University.dailySignupCap` | Whether today's invitation wave is still open. |
| Email budget | `EmailSendCounter` for the UTC day and month, against `EMAIL_DAILY_BUDGET` / `EMAIL_MONTHLY_BUDGET` | The free plan is shared; exhausting it pauses signup verification. See `docs/EMAIL.md`. |

## Capacity bands

| Band | Used / cap | Action |
| --- | --- | --- |
| Comfortable | below 75% | Invite freely. |
| Watch | 75% to 89% | Decide the next cohort or raise the cap. |
| Tight | 90% to 99% | Prepare the waitlist message; expect signups to waitlist within days. |
| Full | 100% or more | New sign-ups join the waitlist. Existing students are unaffected. |

Bands are intentionally coarse and shared by the admin overview card, the
platform table and the weekly markdown. Only a platform admin can change
`signupCap`; the campus admin sees the card and the note.

## Weekly job

`.github/workflows/weekly-metrics.yml` runs Mondays at 06:17 UTC and on demand.
It runs `npm run metrics:weekly` in the GitHub `production` environment against
`PRODUCTION_DATABASE_URL`, writes `ci/weekly-metrics.md` and `.csv`, adds the
markdown to the job summary and uploads both as a 90-day artifact.

The script is read-only (`findMany`/`count` only) and needs no write permission:
the workflow's token is `contents: read`. A manual run before launch gives the
baseline; after launch, compare weeks rather than reading a single number.

`DATABASE_URL` is the only required variable. Locally:

```bash
DATABASE_URL="$DEV_DATABASE_URL" npm run metrics:weekly
```

## What is deliberately not here

- Per-student activity, last-seen times or "who is online" lists.
- Post or message content, even for the pilot's champion users.
- Revenue, ad or engagement-score metrics; there is no advertising in the product.
- Cross-campus comparisons published to campus admins. A campus admin sees only
  their own capacity card.
