# UI audit — ui/responsive-system

**629 defects** across 2626 route states, 13 widths and both themes. Run took 4m 54s.

- Run: [#21](https://github.com/tita-n/konnekt-remake/actions/runs/46252993994)
- Commit: `0d19ce70c8ba`
- Results: `32/21` on `ui-audit-results`
- Images: 56 JPEGs (max 60 per run)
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
| University admin | 16 | 629 |
| Platform admin | 5 | 0 |
| System states | 6 | 0 |

## Defects by width

| Width | Defects |
| ---: | ---: |
| 320px | 32 |
| 360px | 36 |
| 375px | 48 |
| 390px | 48 |
| 412px | 50 |
| 430px | 51 |
| 600px | 52 |
| 768px | 52 |
| 820px | 52 |
| 1024px | 52 |
| 1280px | 52 |
| 1440px | 52 |
| 1920px | 52 |

## Top 40 defects

| Route | State | Width | Theme | Rule | Selector / value | Screenshot |
| --- | --- | ---: | --- | --- | --- | --- |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(1) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/students` | directory | 430 | light | layout-shift | `body — CLS 0.121 during load, largest 0.121 from TBODY.divide-y` | `32/21/shots/admin-students-430-light.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(10) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(11) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(12) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(13) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(14) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(15) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(16) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(17) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(18) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(19) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(2) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(20) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(21) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(22) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(23) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(24) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(25) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(26) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(3) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(4) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(5) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(6) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(7) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(8) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | dark | Touch target under 44px | `ul > li:nth-of-type(9) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | `32/21/shots/admin-communities-1024-dark.jpg` |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(1) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(10) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(11) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(12) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(13) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(14) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(15) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(16) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(17) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(18) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(19) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(2) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |
| `/admin/communities` | communities | 1024 | light | Touch target under 44px | `ul > li:nth-of-type(20) > div > div:nth-of-type(1) > a — 197×20 px, needs at least 44×44 · block truncate text-small font-bold` | — |

_589 more defects are in `summary.json`._

## Fetch the screenshots

```bash
git fetch origin ui-audit-results
git checkout origin/ui-audit-results -- 32/21
open 32/21/summary.md   # macOS; xdg-open on Linux
open 32/21/shots        # all JPEGs for this run
```

_Informational run: defects do not fail the PR unless the repository variable `UI_AUDIT_STRICT` is `true`. Infrastructure failures still fail the workflow._

## Distinct defects (deduplicated across widths and themes)

The run reported **629** rows, which is **27** distinct problems: the same element at several widths is one fix.

| Rule | Distinct | Rows |
| --- | ---: | ---: |
| touch-target | 26 | 628 |
| layout-shift | 1 | 1 |

Routes skipped because their seeded id could not be resolved: 0.
Documented exception in force: calendar day cells at widths under 360px are measured against 40×44 instead of 44×44 (see docs/UI-CONVENTIONS.md); routes that still failed even with it: none.
Route errors (navigation, missing actions, status codes): 0.
Per-page reporting caps reached (1 route/rule pairs): admin-communities · touch-target.

_Engine: `design/responsive-audit/run.mjs` — rules horizontal-overflow, masked-overflow, touch-target, touch-spacing, fixed-bar-collision, overlap, clipped-text, image-aspect, accessible-name, missing-label, layout-shift, contrast. Defects are informational unless `UI_AUDIT_STRICT` is true._
