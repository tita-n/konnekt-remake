# Backups and recovery

Two independent mechanisms: Neon's point-in-time history for fast, short-window
recovery, and an encrypted daily logical dump in object storage for everything
Neon cannot cover (account loss, a bad migration older than the history window,
or leaving Neon).

## 1. Neon point-in-time restore (verified 12 December 2026)

Source: <https://neon.com/docs/introduction/plans>,
<https://neon.com/faqs/free-plan-limits-and-quotas> (last updated 2026-12-07),
<https://neon.com/docs/postgres/backup-restore/history-window>.

| Fact | Neon Free |
| --- | --- |
| History window | **6 hours**, capped at **1 GB of changes** |
| Instant restore | Included, within the history window |
| Branches | 10 per project, including the root branch |
| Manual snapshots | 1 per project |
| Compute | 100 CU-hours per project per month, scale-to-zero after 5 minutes |
| Storage | 1 GB per project, 20 GB across all projects |

So Neon alone gives **RPO ≤ 6 hours** only for changes that fit in 1 GB and only
inside the last six hours. It is not a substitute for a logical backup. A
restore is a branch operation: create a branch at the chosen timestamp, verify
it, then repoint `DATABASE_URL`/`DIRECT_URL` (see the runbook).

Take the one included manual snapshot after the first bootstrap and before any
risky migration.

## 2. Independent encrypted logical backup

`.github/workflows/backup-production.yml` runs daily at **02:17 UTC** (and can
be dispatched). It:

1. connects with a **read-only** database role using `pg_dump --format=custom`;
2. encrypts the dump with **age** to the public key you supply;
3. uploads it to a private S3-compatible bucket as
   `daily/konnekt-YYYY-MM-DD.dump.age`;
4. on Sundays copies the same object to `weekly/konnekt-YYYY-Www.dump.age`;
5. prunes: keeps the newest **7 daily** and **4 weekly** objects, deletes older
   ones;
6. never uploads a dump as a GitHub Actions artifact and never prints the
   database URL.

Both workflows pin `PG_MAJOR` to the Neon project's PostgreSQL major version
(17 by default). If your Neon project is 16, change `PG_MAJOR` in both
`backup-production.yml` and `restore-drill.yml`; a mismatched client fails
loudly instead of producing a silently incomplete restore.

The **private age key stays offline with you**. GitHub only holds the public
key. Losing the private key makes every dump unreadable; back it up in a
password manager and a paper copy.

### Read-only role

Run once in the Neon SQL editor as the database owner (use a long random
password, store it only as `PRODUCTION_BACKUP_DATABASE_URL`):

```sql
CREATE ROLE konnekt_backup LOGIN PASSWORD '<generate-with-openssl-rand-base64-32>';
GRANT CONNECT ON DATABASE neondb TO konnekt_backup;
GRANT USAGE ON SCHEMA public TO konnekt_backup;
GRANT pg_read_all_data TO konnekt_backup;
```

The role can read and cannot write, alter or drop. It is not used by the app.

### Bucket choices (verified 12 December 2026)

| Option | Free allowance | Notes |
| --- | --- | --- |
| Cloudflare R2 | 10 GB-month Standard storage, 1M Class A + 10M Class B operations, **free egress** | S3-compatible; use an R2 API token. <https://developers.cloudflare.com/r2/pricing/> |
| Backblaze B2 | First **10 GB** always free, free egress up to 3× stored data, free A/B/C API calls | S3-compatible. <https://www.backblaze.com/cloud-storage/pricing> |

A 300–500 student pilot produces a dump measured in tens of megabytes, so
7 daily + 4 weekly dumps fit comfortably inside 10 GB. R2 is the recommended
default because egress is always free; B2 is a valid alternative. Keep the
bucket private, versioning off, and a lifecycle rule is unnecessary because the
workflow prunes explicitly.

### Required secrets (GitHub `production` environment)

| Secret | Value |
| --- | --- |
| `PRODUCTION_BACKUP_DATABASE_URL` | `postgresql://konnekt_backup:...@<neon-host>/neondb?sslmode=require` |
| `PRODUCTION_BACKUP_AGE_PUBLIC_KEY` | `age1...` from `age-keygen` (public half only) |
| `PRODUCTION_BACKUP_S3_ENDPOINT` | e.g. `https://<account>.r2.cloudflarestorage.com` |
| `PRODUCTION_BACKUP_S3_BUCKET` | bucket name |
| `PRODUCTION_BACKUP_S3_REGION` | `auto` for R2, the B2 region otherwise |
| `PRODUCTION_BACKUP_S3_ACCESS_KEY_ID` | bucket-scoped access key |
| `PRODUCTION_BACKUP_S3_SECRET_ACCESS_KEY` | bucket-scoped secret |

`PRODUCTION_BACKUP_*` credentials are scoped to this one bucket. They cannot
read application media or any other bucket.

## 3. Restore drill

`scripts/restore-drill.ts` restores a dump into a scratch database and checks:

- the newest applied migration equals `src/lib/db/migration-manifest.json`;
- required tables exist;
- aggregate row counts (users, universities, posts, communities, admins);
- at least one platform admin;
- every community has at least one active owner;
- the restore completed without `pg_restore` errors.

It writes `ci/restore-drill.json` (`ranAt`, `passed`, per-check results and
counts only, never row contents). The production readiness check requires a
passing drill dated within 14 days. `.github/workflows/restore-drill.yml`
downloads the latest encrypted dump and runs it against a scratch Neon branch.

Because the age private key stays offline, the automated drill runs in a
separate `restore-drill` GitHub Environment whose only extra secret is the
`RESTORE_AGE_IDENTITY`, with a required reviewer. If you prefer to keep every
private key offline, run the same script locally with the key on disk; the
result file is what readiness reads.

### Latest result

See `ci/restore-drill.json`. A local end-to-end simulation (demo database dump,
scratch database restore, migration and invariant checks) was run as part of
this change; the file records the exact timestamp and outcome.

## 4. Recovery objectives (honest)

| Scenario | Data loss | Recovery time |
| --- | --- | --- |
| Bad deploy or bad migration within 6 hours | Up to the point of the incident, via a Neon branch | 15–45 minutes |
| Accidental deletion or corruption within 6 hours | Up to 6 hours | 15–45 minutes |
| Loss older than 6 hours, or Neon project loss | Up to **24 hours** (last daily dump) | 1–3 hours (download, decrypt, restore, verify) |
| Object-storage loss | No additional loss if the other copy exists; if both, up to 24 hours | Depends on Neon history |
| Lost age private key | Dumps unreadable; Neon history only | Use Neon history; regenerate the key pair for future dumps |

The daily backup is the real safety net. The 6-hour Neon window is a
convenience, not the plan.
