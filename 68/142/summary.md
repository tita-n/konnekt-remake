# UI audit — ui/phase5-master-detail

**0 defects** across 3302 route states, 13 widths and both themes. Run took 5m 37s.

- Run: [#142](https://github.com/tita-n/konnekt-remake/actions/runs/48492654061)
- Commit: `0b7faa1c7b1f`
- Results: `68/142` on `ui-audit-results`
- Images: 106 JPEGs (max 60 per run)
- Change vs previous run: this is the first recorded run for this PR.

## Defects by route group

| Route group | Route states | Defects |
| --- | ---: | ---: |
| Public and auth | 16 | 0 |
| Pulse | 19 | 0 |
| Profiles and settings | 29 | 0 |
| Communities | 9 | 0 |
| Events and tickets | 19 | 0 |
| Official channel | 4 | 0 |
| University admin | 19 | 0 |
| Platform admin | 5 | 0 |
| System states | 7 | 0 |

## Defects by width

| Width | Defects |
| ---: | ---: |
| 320px | 0 |
| 360px | 0 |
| 375px | 0 |
| 390px | 0 |
| 412px | 0 |
| 430px | 0 |
| 600px | 0 |
| 768px | 0 |
| 820px | 0 |
| 1024px | 0 |
| 1280px | 0 |
| 1440px | 0 |
| 1920px | 0 |

## Top 40 defects

No defects detected in this run.

## Fetch the screenshots

```bash
git fetch origin ui-audit-results
git checkout origin/ui-audit-results -- 68/142
open 68/142/summary.md   # macOS; xdg-open on Linux
open 68/142/shots        # all JPEGs for this run
```

_Informational run: defects do not fail the PR unless the repository variable `UI_AUDIT_STRICT` is `true`. Infrastructure failures still fail the workflow._

## Distinct defects (deduplicated across widths and themes)

The run reported **0** rows, which is **0** distinct problems: the same element at several widths is one fix.

| Rule | Distinct | Rows |
| --- | ---: | ---: |

Routes skipped because their seeded id could not be resolved: 0.
Documented exception in force: calendar day cells at widths under 360px are measured against 40×44 instead of 44×44 (see docs/UI-CONVENTIONS.md); routes that still failed even with it: none.
Evidence frames published: 70 of 72 allowed.
Not measured: none — every route state rendered.
Route errors (navigation, missing actions, status codes): 0.
Per-page reporting caps: none reached, so every finding is listed.

_Engine: `design/responsive-audit/run.mjs` — rules horizontal-overflow, masked-overflow, touch-target, touch-spacing, fixed-bar-collision, overlap, clipped-text, image-aspect, accessible-name, missing-label, layout-shift, contrast. Defects are informational unless `UI_AUDIT_STRICT` is true._
