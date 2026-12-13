# University admin guide

You own the campus space: who gets in, who helps run it, and what is on the
front page.

## Launch

Use the launch checklist on the admin overview. At minimum: set the accent and
policy version, invite a second admin and a reviewer, publish a welcome
announcement, and seed one community post.

## Staff

- **Reviewer** — verification queue only.
- **Moderator** — reports, message reports, communities, events, announcements.
- **University admin** — everything, including team, settings and exports.
- Give the smallest role that does the job. Remove it the day someone leaves.

## Capacity

The platform sets a signup cap (default 500 verified and pending students).
When it is reached, new sign-ups join the waitlist; existing students are
unaffected. A platform admin can change the cap.

## Incidents

A platform admin can put the whole site in read-only mode or switch off one
feature globally or for your campus. Signing in, export, deletion, appeals and
support keep working. You do not need to announce a code freeze yourself;
write the notice and the platform will show it.

## Support and safety

Support requests appear under Support. Reply from your normal mailbox, keep
notes internal, and never ask for a password, code or ID photo. The student
safety centre explains reporting, blocking and evidence to students.

## Policies and re-acceptance

The terms, privacy policy and community rules live in `content/legal/` and are
served at `/legal/terms`, `/legal/privacy` and `/legal/community-rules`. They are
versioned with the code, so the text a student accepted is always recoverable.

When the legal text changes and has been reviewed:

1. Update the markdown file and its `version:` line.
2. In **Admin → University settings**, set **Policy version** to the same
   `YYYY-MM-DD` value and save.
3. Every student at your campus is taken once to `/policy/accept` before they
   can continue. The accepted version and the time are stored; the change is
   audited as `user.policy_accepted` with the old and new version only.

Do not bump the version for a typo fix if you do not want to interrupt students.
A version bump is a real prompt, not a cache refresh.

A lawyer must sign the drafts off before launch; the checklist is
`docs/LEGAL-REVIEW.md`, and the retention schedule is `docs/RETENTION.md`.
