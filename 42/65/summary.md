# UI audit — ui/auth-apply-a

**1 defects** across 2678 route states, 13 widths and both themes. Run took 4m 21s.

- Run: [#65](https://github.com/tita-n/konnekt-remake/actions/runs/47002094129)
- Commit: `eeff74c567b1`
- Results: `42/65` on `ui-audit-results`
- Images: 61 JPEGs (max 60 per run)
- Change vs previous run: this is the first recorded run for this PR.

## Defects by route group

| Route group | Route states | Defects |
| --- | ---: | ---: |
| Public and auth | 16 | 1 |
| Pulse | 17 | 0 |
| Profiles and settings | 11 | 0 |
| Communities | 9 | 0 |
| Events and tickets | 18 | 0 |
| Official channel | 4 | 0 |
| University admin | 16 | 0 |
| Platform admin | 5 | 0 |
| System states | 7 | 0 |

## Defects by width

| Width | Defects |
| ---: | ---: |
| 320px | 1 |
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

| Route | State | Width | Theme | Rule | Selector / value | Screenshot |
| --- | --- | ---: | --- | --- | --- | --- |
| `/login?campus=nova-university` | campus-branded login | 320 | dark | Horizontal overflow | `html — document 337px vs viewport 320px; widest edge 337px · __variable_a918ff __variable_69f412` | `42/65/shots/login-campus-320-dark.jpg` |

## Fetch the screenshots

```bash
git fetch origin ui-audit-results
git checkout origin/ui-audit-results -- 42/65
open 42/65/summary.md   # macOS; xdg-open on Linux
open 42/65/shots        # all JPEGs for this run
```

_Informational run: defects do not fail the PR unless the repository variable `UI_AUDIT_STRICT` is `true`. Infrastructure failures still fail the workflow._

## Distinct defects (deduplicated across widths and themes)

The run reported **1** rows, which is **1** distinct problems: the same element at several widths is one fix.

| Rule | Distinct | Rows |
| --- | ---: | ---: |
| horizontal-overflow | 1 | 1 |

Routes skipped because their seeded id could not be resolved: 0.
Documented exception in force: calendar day cells at widths under 360px are measured against 40×44 instead of 44×44 (see docs/UI-CONVENTIONS.md); routes that still failed even with it: none.
Route errors (navigation, missing actions, status codes): 0.
Per-page reporting caps: none reached, so every finding is listed.

_Engine: `design/responsive-audit/run.mjs` — rules horizontal-overflow, masked-overflow, touch-target, touch-spacing, fixed-bar-collision, overlap, clipped-text, image-aspect, accessible-name, missing-label, layout-shift, contrast. Defects are informational unless `UI_AUDIT_STRICT` is true._
