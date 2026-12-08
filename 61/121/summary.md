# UI audit — ui/phase4-polish

**70 defects** across 3297 route states, 13 widths and both themes. Run took 5m 41s.

- Run: [#121](https://github.com/tita-n/konnekt-remake/actions/runs/48127959060)
- Commit: `14b741aeab6b`
- Results: `61/121` on `ui-audit-results`
- Images: 92 JPEGs (max 60 per run)
- Change vs previous run: this is the first recorded run for this PR.

## Defects by route group

| Route group | Route states | Defects |
| --- | ---: | ---: |
| Public and auth | 16 | 0 |
| Pulse | 19 | 0 |
| Profiles and settings | 29 | 68 |
| Communities | 9 | 0 |
| Events and tickets | 19 | 2 |
| Official channel | 4 | 0 |
| University admin | 19 | 0 |
| Platform admin | 5 | 0 |
| System states | 7 | 0 |

## Defects by width

| Width | Defects |
| ---: | ---: |
| 320px | 68 |
| 360px | 0 |
| 375px | 0 |
| 390px | 0 |
| 412px | 0 |
| 430px | 0 |
| 600px | 0 |
| 768px | 0 |
| 820px | 0 |
| 1024px | 2 |
| 1280px | 0 |
| 1440px | 0 |
| 1920px | 0 |

## Routes not measured

**5 responses were 5xx**, so these routes were not measured and any frames for them show the error page, not the screen. Fix the route before trusting a clean result for it:

| Route | Path | 5xx responses | Widths |
| --- | --- | ---: | --- |
| `people-search` | `/people` | 1 | 1920 |
| `people` | `/people` | 3 | 412, 430, 600 |
| `people-filter` | `/people` | 1 | 1920 |

## Top 40 defects

| Route | State | Width | Theme | Rule | Selector / value | Screenshot |
| --- | --- | ---: | --- | --- | --- | --- |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(1) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/events/mine?tab=going` | going | 1024 | dark | Clipped single-line text | `article > div:nth-of-type(1) > div:nth-of-type(2) > p:nth-of-type(3) > span:nth-of-type(1) — ellipsis hides 50px of 154px and nothing exposes the full text (add a title, or make th` | `61/121/shots/events-mine-going-1024-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(10) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(11) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(12) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(13) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(2) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(3) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(4) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(5) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(6) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(7) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(8) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(9) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-dark.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(1) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(10) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(11) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(12) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(13) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(2) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(3) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(4) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(5) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(6) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(7) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(8) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | discover | 320 | light | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(9) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-320-light.jpg` |
| `/people` | search results | 320 | dark | Touch target under 44px | `div > div > ul > li > a — 36×86 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-search-320-dark.jpg` |
| `/people` | search results | 320 | light | Touch target under 44px | `div > div > ul > li > a — 36×86 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-search-320-light.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(1) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(10) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(11) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(12) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(13) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(14) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(15) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(16) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(17) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(18) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |
| `/people` | shared communities filter | 320 | dark | Touch target under 44px | `div > div:nth-of-type(2) > ul > li:nth-of-type(19) > a — 36×70 px, needs at least 44×44 · flex min-h-11 items-center gap-3` | `61/121/shots/people-filter-320-dark.jpg` |

_30 more defects are in `summary.json`._

## Fetch the screenshots

```bash
git fetch origin ui-audit-results
git checkout origin/ui-audit-results -- 61/121
open 61/121/summary.md   # macOS; xdg-open on Linux
open 61/121/shots        # all JPEGs for this run
```

_Informational run: defects do not fail the PR unless the repository variable `UI_AUDIT_STRICT` is `true`. Infrastructure failures still fail the workflow._

## Distinct defects (deduplicated across widths and themes)

The run reported **70** rows, which is **35** distinct problems: the same element at several widths is one fix.

| Rule | Distinct | Rows |
| --- | ---: | ---: |
| touch-target | 34 | 68 |
| clipped-text | 1 | 2 |

Routes skipped because their seeded id could not be resolved: 0.
Documented exception in force: calendar day cells at widths under 360px are measured against 40×44 instead of 44×44 (see docs/UI-CONVENTIONS.md); routes that still failed even with it: none.
**Not measured** (the server answered 5xx, so the page was not the screen): people-search ×1, people ×3, people-filter ×1. These states are counted as neither defects nor passes.
Route errors (navigation, missing actions, status codes): 31; 5 of them are 5xx on 3 route state(s) and the page was skipped rather than measured.
Per-page reporting caps: none reached, so every finding is listed.

_Engine: `design/responsive-audit/run.mjs` — rules horizontal-overflow, masked-overflow, touch-target, touch-spacing, fixed-bar-collision, overlap, clipped-text, image-aspect, accessible-name, missing-label, layout-shift, contrast. Defects are informational unless `UI_AUDIT_STRICT` is true._
