# Scheduler

Staging uses two layers. An **external scheduler** calls the notification
dispatcher every five minutes. A **single daily GitHub Actions schedule**
(`staging-scheduler.yml`, 03:23 UTC) is the fallback and runs cleanup. Every
individual endpoint workflow remains available through `workflow_dispatch` but
has no schedule of its own.

## Why the split

GitHub's scheduled workflows are best-effort: they can be delayed or dropped
under load, and every started job bills at least one minute even when the shell
work finishes in seconds. A five-minute GitHub schedule would start 288 jobs a
day, about 2,160 minutes in a 30-day month, which is above the free plan's
2,000-minute allowance before any other job runs. Moving the frequent call to a
free external cron removes that cost and gives tighter timing.

## External scheduler setup (staging)

1. Create a free job at <https://cron-job.org> (alternative: UptimeRobot,
   EasyCron, or any scheduler that supports custom headers).
2. URL: `https://<staging-host>/api/cron/notifications`.
3. Method: `POST`. Schedule: every 5 minutes. Timezone: UTC.
4. Add header `Authorization: Bearer <NOTIFICATION_DISPATCH_SECRET>` and
   `Cache-Control: no-store`. Use the same secret as the Vercel staging
   environment; never put it in the repo.
5. Enable failure notifications to the on-call email.
6. Run it once manually and confirm HTTP 200 with a JSON body of counters.

Add a second external job for `/api/cron/announcements` with
`ANNOUNCEMENT_CRON_SECRET` every five minutes if announcements must publish on
time. Reads also publish due notices lazily, so this is optional.

The daily GitHub workflow calls notifications, announcements and account purge
once each, so a missed external run is recovered within a day.

## Monthly budget

| Job | Runs / 30 days | Typical wall time | Billed minutes |
| --- | ---: | ---: | ---: |
| External notification cron (5 min) | 8,640 | ~2 s | 0 GitHub minutes |
| GitHub daily scheduler | 30 | ~20 s (minimum 1 min billed) | 30 |
| Manual `workflow_dispatch` runs | as needed | 1 min each | per run |

Before this change the five-minute GitHub jobs alone used ~2,160 billed minutes
per month across notifications and announcements. After it, scheduled GitHub
usage is 30 minutes per month; the external calls are free at the providers
listed above.

## Rollback

Re-add a `schedule:` block to the relevant workflow and disable the external
job. Do not run both frequent schedules at once: the endpoints are idempotent,
but duplicate runs waste minutes and can double push attempts for a queued row
before its status flips.
