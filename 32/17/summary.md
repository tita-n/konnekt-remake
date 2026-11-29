# UI audit — ui/responsive-system

**93 defects** across 2626 route states, 13 widths and both themes. Run took 6m 23s.

- Run: [#17](https://github.com/tita-n/konnekt-remake/actions/runs/46250660528)
- Commit: `9a2fe1397240`
- Results: `32/17` on `ui-audit-results`
- Images: 81 JPEGs (max 60 per run)
- Change vs previous run: this is the first recorded run for this PR.

## Defects by route group

| Route group | Route states | Defects |
| --- | ---: | ---: |
| Public and auth | 15 | 26 |
| Pulse | 17 | 2 |
| Profiles and settings | 11 | 2 |
| Communities | 9 | 0 |
| Events and tickets | 18 | 34 |
| Official channel | 4 | 0 |
| University admin | 16 | 27 |
| Platform admin | 5 | 2 |
| System states | 6 | 0 |

## Defects by width

| Width | Defects |
| ---: | ---: |
| 320px | 23 |
| 360px | 10 |
| 375px | 22 |
| 390px | 10 |
| 412px | 8 |
| 430px | 6 |
| 600px | 2 |
| 768px | 2 |
| 820px | 2 |
| 1024px | 2 |
| 1280px | 2 |
| 1440px | 2 |
| 1920px | 2 |

## Top 40 defects

| Route | State | Width | Theme | Rule | Selector / value | Screenshot |
| --- | --- | ---: | --- | --- | --- | --- |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 1024 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-1024-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(11) > div > div:nth-of-type(1) — 2px between ul > li:nth-of-type(11) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(11) > div > div:nth-of-type(3)` | `32/17/shots/admin-communities-320-dark.jpg` |
| `/admin/students` | directory | 320 | light | layout-shift | `body — CLS 0.110 during load, largest 0.110 from SPAN.block` | `32/17/shots/admin-students-320-light.jpg` |
| `/events/seed-event-scanner/dashboard` | organiser dashboard | 320 | dark | Clipped single-line text | `section:nth-of-type(3) > ul > li:nth-of-type(1) > div > p:nth-of-type(2) — ellipsis hides 129px of 304px and nothing exposes the full text (add a title, or make the row a link) · t` | `32/17/shots/event-dashboard-320-dark.jpg` |
| `/hashtag/csc204` | top | 375 | dark | touch-spacing | `article:nth-of-type(2) > div:nth-of-type(2) > div > div > p — 4px between div:nth-of-type(2) > div > div > p > a and div:nth-of-type(2) > nav > ul > li:nth-of-type(5) > a, needs at` | `32/17/shots/hashtag-top-375-dark.jpg` |
| `/platform` | overview | 320 | dark | Clipped single-line text | `div:nth-of-type(1) > ul > li:nth-of-type(2) > span:nth-of-type(1) > span:nth-of-type(2) — ellipsis hides 28px of 215px and nothing exposes the full text (add a title, or make the r` | `32/17/shots/platform-overview-320-dark.jpg` |
| `/settings/privacy` | privacy settings | 360 | dark | touch-spacing | `div > div > form > section:nth-of-type(3) > label — 6px between div > form > section:nth-of-type(3) > label > input and div:nth-of-type(2) > nav > ul > li:nth-of-type(4) > a, needs` | `32/17/shots/settings-privacy-360-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 1024 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-1024-light.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 1280 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | — |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 1280 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | — |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 1440 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | — |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 1440 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | — |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 1920 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | — |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 1920 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | — |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 320 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-320-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 320 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-320-light.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 360 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-360-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 360 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-360-light.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 375 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-375-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 375 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-375-light.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 390 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-390-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 390 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-390-light.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 412 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-412-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 412 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-412-light.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 430 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-430-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 430 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-430-light.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 600 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-600-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 600 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-600-light.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 768 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-768-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 768 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-768-light.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 820 | dark | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-820-dark.jpg` |
| `/p/6bbc5205-1c06-4e3a-a50f-98340cc006ef` | public post preview | 820 | light | Touch target under 44px | `body > main > footer > a:nth-of-type(1) — 41×44 px, needs at least 44×44 · inline-flex min-h-11 items-center hover:text-fg` | `32/17/shots/public-post-820-light.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(12) > div > div:nth-of-type(1) — 1px between ul > li:nth-of-type(12) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(12) > div > div:nth-of-type(3)` | `32/17/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(14) > div > div:nth-of-type(1) — 7px between ul > li:nth-of-type(14) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(14) > div > div:nth-of-type(3)` | `32/17/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(2) > div > div:nth-of-type(1) — 4px between ul > li:nth-of-type(2) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(2) > div > div:nth-of-type(3) > ` | `32/17/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(6) > div > div:nth-of-type(1) — 5px between ul > li:nth-of-type(6) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(6) > div > div:nth-of-type(3) > ` | `32/17/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | dark | touch-spacing | `div > ul > li:nth-of-type(8) > div > div:nth-of-type(1) — 7px between ul > li:nth-of-type(8) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(8) > div > div:nth-of-type(3) > ` | `32/17/shots/admin-communities-320-dark.jpg` |
| `/admin/communities` | communities | 320 | light | touch-spacing | `div > ul > li:nth-of-type(11) > div > div:nth-of-type(1) — 2px between ul > li:nth-of-type(11) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(11) > div > div:nth-of-type(3)` | `32/17/shots/admin-communities-320-light.jpg` |
| `/admin/communities` | communities | 320 | light | touch-spacing | `div > ul > li:nth-of-type(12) > div > div:nth-of-type(1) — 1px between ul > li:nth-of-type(12) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(12) > div > div:nth-of-type(3)` | `32/17/shots/admin-communities-320-light.jpg` |
| `/admin/communities` | communities | 320 | light | touch-spacing | `div > ul > li:nth-of-type(14) > div > div:nth-of-type(1) — 7px between ul > li:nth-of-type(14) > div > div:nth-of-type(1) > a and ul > li:nth-of-type(14) > div > div:nth-of-type(3)` | `32/17/shots/admin-communities-320-light.jpg` |

_53 more defects are in `summary.json`._

## Fetch the screenshots

```bash
git fetch origin ui-audit-results
git checkout origin/ui-audit-results -- 32/17
open 32/17/summary.md   # macOS; xdg-open on Linux
open 32/17/shots        # all JPEGs for this run
```

_Informational run: defects do not fail the PR unless the repository variable `UI_AUDIT_STRICT` is `true`. Infrastructure failures still fail the workflow._

## Distinct defects (deduplicated across widths and themes)

The run reported **93** rows, which is **18** distinct problems: the same element at several widths is one fix.

| Rule | Distinct | Rows |
| --- | ---: | ---: |
| touch-spacing | 12 | 30 |
| clipped-text | 4 | 36 |
| touch-target | 1 | 26 |
| layout-shift | 1 | 1 |

Routes skipped because their seeded id could not be resolved: 0.
Documented exception in force: calendar day cells at widths under 360px are measured against 40×44 instead of 44×44 (see docs/UI-CONVENTIONS.md); routes that still failed even with it: none.
Route errors (navigation, missing actions, status codes): 0.
Per-page reporting caps: none reached, so every finding is listed.

_Engine: `design/responsive-audit/run.mjs` — rules horizontal-overflow, masked-overflow, touch-target, touch-spacing, fixed-bar-collision, overlap, clipped-text, image-aspect, accessible-name, missing-label, layout-shift, contrast. Defects are informational unless `UI_AUDIT_STRICT` is true._
