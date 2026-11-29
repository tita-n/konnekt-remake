# UI audit — ui/responsive-system

**699 defects** across 2626 route states, 13 widths and both themes. Run took 4m 6s.

- Run: [#16](https://github.com/tita-n/konnekt-remake/actions/runs/46249368217)
- Commit: `911c9ff82705`
- Results: `32/16` on `ui-audit-results`
- Images: 156 JPEGs (max 60 per run)
- Change vs previous run: this is the first recorded run for this PR.

## Defects by route group

| Route group | Route states | Defects |
| --- | ---: | ---: |
| Public and auth | 15 | 78 |
| Pulse | 17 | 133 |
| Profiles and settings | 11 | 80 |
| Communities | 9 | 0 |
| Events and tickets | 18 | 224 |
| Official channel | 4 | 0 |
| University admin | 16 | 156 |
| Platform admin | 5 | 28 |
| System states | 6 | 0 |

## Defects by width

| Width | Defects |
| ---: | ---: |
| 320px | 126 |
| 360px | 108 |
| 375px | 60 |
| 390px | 47 |
| 412px | 46 |
| 430px | 44 |
| 600px | 38 |
| 768px | 38 |
| 820px | 38 |
| 1024px | 40 |
| 1280px | 38 |
| 1440px | 38 |
| 1920px | 38 |

## Top 40 defects

| Route | State | Width | Theme | Rule | Selector / value | Screenshot |
| --- | --- | ---: | --- | --- | --- | --- |
| `/admin/reports/cmx1nt08e00htoyagf4lk6dl5` | report detail | 320 | dark | Touch target under 44px | `div > div > div:nth-of-type(2) > div:nth-of-type(1) > a — 16×44 px, needs at least 44×44 · flex size-11 items-center justify-center` | `32/16/shots/admin-report-detail-320-dark.jpg` |
| `/admin/reports` | queue | 1024 | dark | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | — |
| `/admin/students/cmx1nsyu3001moyagoa9ofqpr` | student drawer | 1024 | dark | Touch target under 44px | `div:nth-of-type(2) > ul > li > div > a — 50×20 px, needs at least 44×44 · font-semibold text-accent-ink hover:underline` | — |
| `/admin` | overview | 1024 | dark | Touch target under 44px | `div > div:nth-of-type(2) > div:nth-of-type(1) > div > a — 49×20 px, needs at least 44×44 · text-small font-semibold text-accent-ink hover:underline` | — |
| `/compose?type=poll` | poll composer | 1024 | dark | Touch target under 44px | `#poll-duration — 91×32 px, needs at least 44×44 · h-8 rounded-full bg-accent-soft px-3` | — |
| `/compose?type=question` | question composer | 1024 | dark | Touch target under 44px | `#topic-tag — 640×40 px, needs at least 44×44 · h-10 rounded-[12px] border border-border` | — |
| `/drafts` | drafts | 1024 | dark | Touch target under 44px | `li > div > div:nth-of-type(1) > div > button — 40×40 px, needs at least 44×44 · -mr-2 -mt-1 flex size-10` | — |
| `/events/seed-event-scanner/dashboard` | organiser dashboard | 1024 | dark | Touch target under 44px | `main > div > div > div > a:nth-of-type(1) — 127×20 px, needs at least 44×44 · text-small font-semibold text-accent-ink underline` | — |
| `/events/seed-event-scanner/ticket` | ticket | 1024 | dark | Touch target under 44px | `main > div > div > div:nth-of-type(4) > a — 95×16 px, needs at least 44×44 · font-semibold underline underline-offset-4` | — |
| `/events` | calendar | 320 | dark | Touch target under 44px | `div:nth-of-type(3) > div > div > div:nth-of-type(2) > button:nth-of-type(1) — 37×44 px, needs at least 40×44 (documented calendar-day exception) · relative flex h-11 min-h-11` | `32/16/shots/events-calendar-320-dark.jpg` |
| `/p/f3a38839-992c-4ca0-b14a-d43fa3873db1` | public post preview | 1024 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | — |
| `/platform` | overview | 1024 | dark | Touch target under 44px | `div > div:nth-of-type(2) > div:nth-of-type(1) > div > a — 63×20 px, needs at least 44×44 · text-small font-semibold text-accent-ink hover:underline` | `32/16/shots/platform-overview-1024-dark.jpg` |
| `/profile/aisha_bello` | other profile | 1024 | dark | Touch target under 44px | `main > div > header > div > button — 40×40 px, needs at least 44×44 · flex size-10 items-center justify-center` | — |
| `/settings/account` | account and sessions | 1024 | dark | Touch target under 44px | `div > div > section:nth-of-type(1) > details > summary — 386×20 px, needs at least 44×44 · cursor-pointer text-small font-semibold text-accent-ink` | — |
| `/settings/blocked` | blocked and muted | 1024 | dark | Touch target under 44px | `div:nth-of-type(2) > div > ul > li > button — 92×40 px, needs at least 44×44 · min-h-10 shrink-0 rounded-full border` | — |
| `/signup` | find university | 1024 | dark | Touch target under 44px | `div > div:nth-of-type(2) > div > p > button — 113×20 px, needs at least 44×44 · font-semibold text-accent-ink underline-offset-2 hover:underline` | `32/16/shots/find-university-1024-dark.jpg` |
| `/admin/academic` | academic tree | 320 | dark | Clipped single-line text | `ul[role="group"] > li[role="treeitem"] > div > span:nth-of-type(1) > span:nth-of-type(1) — ellipsis hides 5px of 104px and nothing exposes the full text (add a title, or make the r` | — |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(11) > div > div:nth-of-type(1) — 2px between ul > li:nth-of-type(11) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(11) > div > div:nth-of-type(3)` | — |
| `/admin/reports` | queue | 1024 | dark | touch-spacing | `div > div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) — 6px between div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) and` | — |
| `/events/mine?tab=going` | going | 1024 | dark | Clipped single-line text | `li:nth-of-type(4) > article > div:nth-of-type(2) > div > span — ellipsis hides 64px of 125px and nothing exposes the full text (add a title, or make the row a link) · truncate text` | — |
| `/events/seed-event-scanner/dashboard` | organiser dashboard | 320 | dark | Clipped single-line text | `section:nth-of-type(3) > ul > li:nth-of-type(1) > div > p:nth-of-type(2) — ellipsis hides 129px of 304px and nothing exposes the full text (add a title, or make the row a link) · t` | `32/16/shots/event-dashboard-320-dark.jpg` |
| `/events` | calendar | 320 | dark | touch-spacing | `div > div:nth-of-type(3) > div > div > div:nth-of-type(2) — 2px between div:nth-of-type(3) > div > div > div:nth-of-type(2) > button:nth-of-type(1) and div:nth-of-type(3) > div > d` | `32/16/shots/events-calendar-320-dark.jpg` |
| `/hashtag/csc204` | top | 375 | dark | touch-spacing | `article:nth-of-type(2) > div:nth-of-type(2) > div > div > p — 4px between div:nth-of-type(2) > div > div > p > a and div:nth-of-type(2) > nav > ul > li:nth-of-type(5) > a, needs at` | — |
| `/platform` | overview | 320 | dark | Clipped single-line text | `div:nth-of-type(1) > ul > li:nth-of-type(2) > span:nth-of-type(1) > span:nth-of-type(2) — ellipsis hides 28px of 215px and nothing exposes the full text (add a title, or make the r` | `32/16/shots/platform-overview-320-dark.jpg` |
| `/pulse` | my department | 390 | dark | touch-spacing | `article:nth-of-type(1) > div:nth-of-type(2) > div > div > p — 4px between div:nth-of-type(2) > div > div > p > a and div:nth-of-type(2) > nav > ul > li:nth-of-type(3) > button, nee` | — |
| `/settings/privacy` | privacy settings | 360 | dark | touch-spacing | `div > div > form > section:nth-of-type(3) > label — 6px between div > form > section:nth-of-type(3) > label > input and div:nth-of-type(2) > nav > ul > li:nth-of-type(4) > a, needs` | `32/16/shots/settings-privacy-360-dark.jpg` |
| `/admin/reports/cmx1nt08e00htoyagf4lk6dl5` | report detail | 320 | light | Touch target under 44px | `div > div > div:nth-of-type(2) > div:nth-of-type(1) > a — 16×44 px, needs at least 44×44 · flex size-11 items-center justify-center` | `32/16/shots/admin-report-detail-320-light.jpg` |
| `/admin/reports/cmx1nt08e00htoyagf4lk6dl5` | report detail | 360 | dark | Touch target under 44px | `div > div > div:nth-of-type(2) > div:nth-of-type(1) > a — 40×44 px, needs at least 44×44 · flex size-11 items-center justify-center` | `32/16/shots/admin-report-detail-360-dark.jpg` |
| `/admin/reports/cmx1nt08e00htoyagf4lk6dl5` | report detail | 360 | light | Touch target under 44px | `div > div > div:nth-of-type(2) > div:nth-of-type(1) > a — 40×44 px, needs at least 44×44 · flex size-11 items-center justify-center` | `32/16/shots/admin-report-detail-360-light.jpg` |
| `/admin/reports` | queue | 1024 | light | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | — |
| `/admin/reports` | queue | 1280 | dark | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | — |
| `/admin/reports` | queue | 1280 | light | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | — |
| `/admin/reports` | queue | 1440 | dark | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | — |
| `/admin/reports` | queue | 1440 | light | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | — |
| `/admin/reports` | queue | 1920 | dark | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | — |
| `/admin/reports` | queue | 1920 | light | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | — |
| `/admin/reports` | queue | 320 | dark | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | `32/16/shots/admin-reports-320-dark.jpg` |
| `/admin/reports` | queue | 320 | dark | Touch target under 44px | `div:nth-of-type(2) > div > div:nth-of-type(2) > div:nth-of-type(1) > a — 16×44 px, needs at least 44×44 · flex size-11 items-center justify-center` | `32/16/shots/admin-reports-320-dark.jpg` |
| `/admin/reports` | queue | 320 | light | Touch target under 44px | `div > div:nth-of-type(1) > header > div[role="group"]:nth-of-type(2) > a:nth-of-type(1) — 39×44 px, needs at least 44×44 · inline-flex -my-1.5 min-h-11 items-center` | `32/16/shots/admin-reports-320-light.jpg` |
| `/admin/reports` | queue | 320 | light | Touch target under 44px | `div:nth-of-type(2) > div > div:nth-of-type(2) > div:nth-of-type(1) > a — 16×44 px, needs at least 44×44 · flex size-11 items-center justify-center` | `32/16/shots/admin-reports-320-light.jpg` |

_659 more defects are in `summary.json`._

## Fetch the screenshots

```bash
git fetch origin ui-audit-results
git checkout origin/ui-audit-results -- 32/16
open 32/16/summary.md   # macOS; xdg-open on Linux
open 32/16/shots        # all JPEGs for this run
```

_Informational run: defects do not fail the PR unless the repository variable `UI_AUDIT_STRICT` is `true`. Infrastructure failures still fail the workflow._

## Distinct defects (deduplicated across widths and themes)

The run reported **699** rows, which is **70** distinct problems: the same element at several widths is one fix.

| Rule | Distinct | Rows |
| --- | ---: | ---: |
| touch-target | 46 | 578 |
| touch-spacing | 16 | 59 |
| clipped-text | 8 | 62 |

Routes skipped because their seeded id could not be resolved: 0.
Documented exception in force: calendar day cells at widths under 360px are measured against 40×44 instead of 44×44 (see docs/UI-CONVENTIONS.md); routes that still failed even with it: events-calendar.
Route errors (navigation, missing actions, status codes): 0.
Per-page reporting caps reached (1 route/rule pairs): events-calendar · touch-target.

_Engine: `design/responsive-audit/run.mjs` — rules horizontal-overflow, masked-overflow, touch-target, touch-spacing, fixed-bar-collision, overlap, clipped-text, image-aspect, accessible-name, missing-label, layout-shift, contrast. Defects are informational unless `UI_AUDIT_STRICT` is true._
