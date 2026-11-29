# UI audit — ui/responsive-system

**26 defects** across 2626 route states, 13 widths and both themes. Run took 3m 52s.

- Run: [#20](https://github.com/tita-n/konnekt-remake/actions/runs/46252024837)
- Commit: `168a28eeb5a7`
- Results: `32/20` on `ui-audit-results`
- Images: 42 JPEGs (max 60 per run)
- Change vs previous run: this is the first recorded run for this PR.

## Defects by route group

| Route group | Route states | Defects |
| --- | ---: | ---: |
| Public and auth | 15 | 0 |
| Pulse | 17 | 0 |
| Profiles and settings | 11 | 0 |
| Communities | 9 | 0 |
| Events and tickets | 18 | 0 |
| Official channel | 4 | 0 |
| University admin | 16 | 26 |
| Platform admin | 5 | 0 |
| System states | 6 | 0 |

## Defects by width

| Width | Defects |
| ---: | ---: |
| 320px | 12 |
| 360px | 0 |
| 375px | 12 |
| 390px | 2 |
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
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(11) > div > div:nth-of-type(1) — 2px between ul > li:nth-of-type(11) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(11) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(12) > div > div:nth-of-type(1) — 1px between ul > li:nth-of-type(12) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(12) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(14) > div > div:nth-of-type(1) — 7px between ul > li:nth-of-type(14) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(14) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(2) > div > div:nth-of-type(1) — 4px between ul > li:nth-of-type(2) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(2) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(6) > div > div:nth-of-type(1) — 5px between ul > li:nth-of-type(6) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(6) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(8) > div > div:nth-of-type(1) — 7px between ul > li:nth-of-type(8) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(8) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | light | touch-spacing | `div > ul > li:nth-of-type(11) > div > div:nth-of-type(1) — 2px between ul > li:nth-of-type(11) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(11) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-320-light.jpg` |
| `/admin/communities` | communities | 320 | light | touch-spacing | `div > ul > li:nth-of-type(12) > div > div:nth-of-type(1) — 1px between ul > li:nth-of-type(12) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(12) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-320-light.jpg` |
| `/admin/communities` | communities | 320 | light | touch-spacing | `div > ul > li:nth-of-type(14) > div > div:nth-of-type(1) — 7px between ul > li:nth-of-type(14) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(14) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-320-light.jpg` |
| `/admin/communities` | communities | 320 | light | touch-spacing | `div > ul > li:nth-of-type(2) > div > div:nth-of-type(1) — 4px between ul > li:nth-of-type(2) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(2) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-320-light.jpg` |
| `/admin/communities` | communities | 320 | light | touch-spacing | `div > ul > li:nth-of-type(6) > div > div:nth-of-type(1) — 5px between ul > li:nth-of-type(6) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(6) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-320-light.jpg` |
| `/admin/communities` | communities | 320 | light | touch-spacing | `div > ul > li:nth-of-type(8) > div > div:nth-of-type(1) — 7px between ul > li:nth-of-type(8) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(8) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-320-light.jpg` |
| `/admin/communities` | communities | 375 | dark | touch-spacing | `div > ul > li:nth-of-type(11) > div > div:nth-of-type(1) — 5px between ul > li:nth-of-type(11) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(11) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-375-dark.jpg` |
| `/admin/communities` | communities | 375 | dark | touch-spacing | `div > ul > li:nth-of-type(12) > div > div:nth-of-type(1) — 4px between ul > li:nth-of-type(12) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(12) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-375-dark.jpg` |
| `/admin/communities` | communities | 375 | dark | touch-spacing | `div > ul > li:nth-of-type(17) > div > div:nth-of-type(1) — 2px between ul > li:nth-of-type(17) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(17) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-375-dark.jpg` |
| `/admin/communities` | communities | 375 | dark | touch-spacing | `div > ul > li:nth-of-type(18) > div > div:nth-of-type(1) — 6px between ul > li:nth-of-type(18) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(18) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-375-dark.jpg` |
| `/admin/communities` | communities | 375 | dark | touch-spacing | `div > ul > li:nth-of-type(2) > div > div:nth-of-type(1) — 7px between ul > li:nth-of-type(2) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(2) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-375-dark.jpg` |
| `/admin/communities` | communities | 375 | dark | touch-spacing | `div > ul > li:nth-of-type(7) > div > div:nth-of-type(1) — 1px between ul > li:nth-of-type(7) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(7) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-375-dark.jpg` |
| `/admin/communities` | communities | 375 | light | touch-spacing | `div > ul > li:nth-of-type(11) > div > div:nth-of-type(1) — 5px between ul > li:nth-of-type(11) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(11) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-375-light.jpg` |
| `/admin/communities` | communities | 375 | light | touch-spacing | `div > ul > li:nth-of-type(12) > div > div:nth-of-type(1) — 4px between ul > li:nth-of-type(12) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(12) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-375-light.jpg` |
| `/admin/communities` | communities | 375 | light | touch-spacing | `div > ul > li:nth-of-type(17) > div > div:nth-of-type(1) — 2px between ul > li:nth-of-type(17) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(17) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-375-light.jpg` |
| `/admin/communities` | communities | 375 | light | touch-spacing | `div > ul > li:nth-of-type(18) > div > div:nth-of-type(1) — 6px between ul > li:nth-of-type(18) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(18) > div > div:nth-of-type(3)` | `32/20/shots/admin-communities-375-light.jpg` |
| `/admin/communities` | communities | 375 | light | touch-spacing | `div > ul > li:nth-of-type(2) > div > div:nth-of-type(1) — 7px between ul > li:nth-of-type(2) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(2) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-375-light.jpg` |
| `/admin/communities` | communities | 375 | light | touch-spacing | `div > ul > li:nth-of-type(7) > div > div:nth-of-type(1) — 1px between ul > li:nth-of-type(7) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(7) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-375-light.jpg` |
| `/admin/communities` | communities | 390 | dark | touch-spacing | `div > ul > li:nth-of-type(9) > div > div:nth-of-type(1) — 4px between ul > li:nth-of-type(9) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(9) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-390-dark.jpg` |
| `/admin/communities` | communities | 390 | light | touch-spacing | `div > ul > li:nth-of-type(9) > div > div:nth-of-type(1) — 4px between ul > li:nth-of-type(9) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(9) > div > div:nth-of-type(3) > ` | `32/20/shots/admin-communities-390-light.jpg` |

## Fetch the screenshots

```bash
git fetch origin ui-audit-results
git checkout origin/ui-audit-results -- 32/20
open 32/20/summary.md   # macOS; xdg-open on Linux
open 32/20/shots        # all JPEGs for this run
```

_Informational run: defects do not fail the PR unless the repository variable `UI_AUDIT_STRICT` is `true`. Infrastructure failures still fail the workflow._

## Distinct defects (deduplicated across widths and themes)

The run reported **26** rows, which is **10** distinct problems: the same element at several widths is one fix.

| Rule | Distinct | Rows |
| --- | ---: | ---: |
| touch-spacing | 10 | 26 |

Routes skipped because their seeded id could not be resolved: 0.
Documented exception in force: calendar day cells at widths under 360px are measured against 40×44 instead of 44×44 (see docs/UI-CONVENTIONS.md); routes that still failed even with it: none.
Route errors (navigation, missing actions, status codes): 0.
Per-page reporting caps: none reached, so every finding is listed.

_Engine: `design/responsive-audit/run.mjs` — rules horizontal-overflow, masked-overflow, touch-target, touch-spacing, fixed-bar-collision, overlap, clipped-text, image-aspect, accessible-name, missing-label, layout-shift, contrast. Defects are informational unless `UI_AUDIT_STRICT` is true._
