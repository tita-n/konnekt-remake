# UI conventions

The refined UI keeps Konnekt's Phase 1 behaviour and data contracts. These
rules are for presentation changes only.

## Boundaries

- UI components must not call Prisma or tenant-scoped services directly. Server
  components receive already-authorized view models; client components use the
  existing `apiGet`/`apiPost`/`apiPatch` helpers.
- Never reimplement audience filtering, block/mute checks, moderation rules or
  role checks in a component.
- Public share previews render one blurred line for `PUBLIC` posts and generic
  copy for everything else. No author, avatar, count, media, campus name or
  fabricated image may appear there.
- Keep `src/lib/security/*`, `src/lib/env.ts`, `src/middleware.ts`,
  `next.config.ts` security headers and `src/lib/db/platform.ts` out of design
  changes.

## Tokens and surfaces

- Colours, radii, shadows and fonts come from `src/styles/tokens.css` and
  `tailwind.config.ts`. Do not hardcode a hex value in a component unless it is
  part of an illustration or a fixed preview swatch.
- University accents arrive through `accentCssVars()` on a subtree. Use
  `bg-accent`/`text-accent-fg` for filled controls, `bg-accent-soft`/
  `text-accent-ink` or `text-accent-soft-fg` for tinted surfaces, and
  `text-accent-ink` for accent-coloured text on the page.
- **`bg-accent-soft` never takes `text-accent`.** The accent is a *fill*: on its
  own tint it measured 2.4:1 in dark mode (`--accent` on `--accent-soft`) and
  3.0:1 on the page background, both under AA for the small semibold text that
  selected chips, reaction pills and "Reported" badges use. The tinted pair is
  `text-accent-soft-fg` (which flips to a light lavender in dark) and the
  on-page pair is `text-accent-ink`. Three messaging/admin controls had the fill
  on the tint; the audit found them the moment those screens were measured.
- `--success-solid` is the accessible filled-green token. White text on it must
  clear 4.5:1.
- Paper surfaces use hairline borders and flat cards. Glass is limited to the
  top bar, bottom tab bar and bottom sheets. Use the existing `glass` class and
  keep the solid fallback (`data-glass="solid"`, reduced transparency, Data
  saver) working.
- Use the responsive shell classes rather than new fixed widths. The feed is
  `max-w-feed`; admin consoles use the sidebar on desktop and horizontal
  navigation on mobile.
- Split a layout on the **container**, not the window, when the element lives
  inside the shell's content lane: `src/styles/inbox.css` declares
  `.inbox-lane` / `.thread-lane` and `@container` rules for the inbox panes and
  the chat measure. A `lg:` test inside a `max-w-feed` (40rem) column asks the
  wrong question — the window is 1024px and the lane is 640px, so the breakpoint
  says there is room when there is not. Container queries are already a shared
  primitive here (`overflow-x-auto lg:hidden` was never enough; `has-[]` variants
  are used across the product), and the shell widens its own middle track for
  routes that render a lane, through one `:has()` rule.
  Two rules of containment apply: an element with `container-type` becomes the
  containing block for `position: fixed` descendants, so no container may wrap
  the chat composer or a fixed bar; and `@container` needs the container to be a
  proper *ancestor* — an element cannot query itself.

## Components

- `Chip`: pass sizing classes through `className`; the selected colour is
  applied last so `text-small` cannot override `text-accent-fg`.
- Native form controls must remain the interactive element. Custom radios and
  checkboxes should be transparent overlays on the native input, not
  `sr-only` inputs covered by a label.
- Accessible names must be unique for the field they describe. Poll inputs are
  “Option 1…4”; the auxiliary buttons are “Clear answer 1…4” or
  “Remove answer 1…4”.
- Every icon-only button needs an `aria-label`; decorative icons use
  `aria-hidden="true"`.
- Empty, error and offline states use the shared `EmptyState`/`ErrorState`
  components and the local illustrations in `public/assets/illustrations/`.
- Status changes use `role="status"`; validation failures use `role="alert"`.
- Menus use the existing `BottomSheet`/`MenuItem` primitives. Do not introduce a
  second focus trap or a parallel dialog implementation.

## Accessibility

- Serious and critical axe violations are release blockers. Run
  `npm run test:e2e` before calling a visual change done.
- Body text must be 4.5:1; large text and non-text UI boundaries may use 3:1
  only where WCAG allows it.
- Anything fixed that has to clear the bottom chrome uses
  `--tab-bar-height` / `--sticky-bottom` from `tokens.css`, not a re-typed rem.
  The chat composer guessed `3.5rem` against a 4 rem (`h-16`) tab bar for months
  and its bottom 8 px lived under the nav; the audit scored it as an overlap the
  thumb would hit. Same rule for sheets: the tab bar is `lg:hidden`, so a fixed
  offset only belongs below `lg`.
- Preserve a visible focus ring (`:focus-visible`), 44 px touch targets on
  **every** interactive control, and the skip link. The floor lives in the
  primitives, not in per-page overrides: `buttonSizes` is `sm`/`md` = 44 px and
  `lg` = 48 px, `Chip` and `SegmentedControl` are 44 px, `Checkbox` labels the
  whole row so the 20 px box is never the only hit target, and `Switch` grows its
  button to 44 px with `-my-2` so the visible 28 px track is unchanged. Density
  comes from padding, gap and type size — never from a shorter box. The CI UI
  audit (`design/responsive-audit/run.mjs`) reports any interactive box below
  44×44 and any side-by-side pair closer than 8 px, so this is enforced, not
  advisory.
- The 44 px floor has exactly one documented exception: the **events month grid**.
  A seven-column calendar cannot fit 44 px columns in a 320–359 px viewport, so day
  cells there are measured against **40 px wide × 44 px tall**, and only for elements
  inside `[data-ui-audit="calendar-days"]` at widths under 360 px (WCAG 2.2 AA's
  minimum target is 24×24, so this still passes). The restructured cell is what makes
  it small instead of untappable: the `<button>` fills its whole grid column and is
  44 px tall, while a 34 px inner span paints the date circle, and the card/grid
  bleeds reclaim the gutter. `design/responsive-audit/run.mjs` reports the exception
  in `summary.json` and in the PR comment rather than applying it silently, and no
  other control may borrow it — a component that wants a smaller target needs its own
  entry here, a scoped attribute, and a reason stated in the pull request.
- A 44 px target does not have to *look* 44 px. Where a control's visual is
  deliberately smaller than its hit box — the month-grid day cell (34 px circle), the pulse
  audience chip (32 px pill), the students row-select (20 px square) — the interactive element
  carries the height and an inner `span` paints the visual. Shrinking the primitive at the call
  site (`className="size-9"` on an `IconButton`, `min-h-8` on a `Chip`) is the opposite move and
  is how one screen ended up with 882 defects. Negative margins may cancel the growth in the
  layout (`-my-1.5`, `-m-3.5`), but the box a thumb has to land on stays 44 px.
- Never encode meaning with colour alone. Pair status colour with text or an
  icon.
- Motion must respect `prefers-reduced-motion`; blur is never animated.
- Dark mode is a first-class theme: check every new token and illustration in
  both themes.

## Assets and content

- Prefer CSS, inline SVG and the clay-avatar/illustration components over
  bitmap assets.
- Seed imagery lives under `public/seed/`. Design review screenshots live under
  `design/review/` and are not runtime assets.
- Use sentence case, plain campus language and the existing account labels.
  Avoid hardcoded student names in shared/public UI unless they come from data.
- The seeded university is Nova University. Keep seed content fictional and
  keep the production seed guard untouched.

## Tests

- Presentation helpers get pure unit tests under `src/**/*.test.ts` or
  `tests/unit/`; both are included by Vitest.
- UI changes that alter a flow need an e2e assertion, not only a screenshot.
- E2E data must be unique per run and cleaned up. Blocks are durable and
  symmetric, so they must be removed through the authenticated API with the
  CSRF header.
- Do not add `.skip`/`.only` or weaken assertions to make a visual check pass.

## Phase 3 event surfaces

- Event cards use a **ticket shape**: a 16:9 cover, a date block, then a dashed
  perforation above the RSVP stub with two circular notches cut into the card
  edge. This is the only card shape that deviates from the standard 16px card.
- The **neo-brutalist** treatment (2px ink border, hard offset shadow) is
  reserved for two surfaces: the RSVP confirmation and the Welcome call to
  action. Nothing else gets it — no panels, no other buttons. Both use the
  `.neo-brutal` class or the `brutal` button variant, which carry the ink from
  `--fg` and `--border-strong` so the dark theme is handled in one place.
- Critical notices use the amber highlight tokens and always sit above the feed
  or channel list. Normal official banners are a single quiet row and are not
  sticky.
- Event cover defaults are generated from the category accent, so a missing
  photo still looks intentional and never falls back to a grey placeholder.
- The floating **Create event** button follows the same raised `create` button
  treatment as the composer trigger and respects the bottom safe area.

## Sign-in and sign-up frames (Direction A)

These are the only screens where a university identity may appear, and they
follow one rule set. `src/components/auth/directions/` holds the three
directions under review; **Direction A** is the one applied here.

- **Brand, by data.** `AuthBrand` has two states and picks between them from the
  data, never from the screen: no university yet (Welcome, Find your university,
  Log in, Forgot and Reset password) shows the Konnekt wordmark; a university in
  play (any `/<slug>` step, onboarding, status, resubmit, suspended) shows that
  campus's logo, short name and accent, with a monogram tile when `logoUrl` is
  null. Platform-level pages never wear a campus identity, and a campus page
  never wears the platform's as a stand-in for missing data. The tile is
  `alt=""` because the name is printed next to it; only a lone logo gets
  `"<short> logo"` as its accessible name.
- **One promise line, in the tint.** `AuthShell` renders `description` in an
  `bg-accent-soft` panel under the title — that panel is where "a real person
  reviews it", "deleted after the review" and "we don't confirm whether an
  account exists" live. Say the reassurance once per screen, not once per card.
  The page that explains why it needs an ID card must say what happens to the
  photo.
- **Step indicator and time estimate.** Multi-step flows keep `Stepper` above
  the title and pass a plain-language `estimate` ("About a minute, plus the code
  that lands in your inbox"). An estimate is a duration the reader can verify,
  not a statistic: never invent "9 out of 10 students" or a testimonial.
  `Stepper` takes `compact` for these flows and is **off by default** so the
  gallery and the screen previews keep the geometry CI audited. In compact mode
  labels come back at `md`, not `sm`: the auth column is `max-w-md` at every
  width, so `sm` would crowd three labels and their connectors into 448px next
  to the wider dot boxes. The dot's 44px hit box wraps an unchanged 24px paint.
- **Vouching is gated on the flag, not on the design.** The vouch card renders
  only when `university.vouchingEnabled`, and the vouch page handles
  "enabled, but nobody listed" as its own state. Any capability that depends on
  university data renders from that data, with the fallback written out.
- **A raised card is a choice, not a default.** `AuthShell card` is on where the
  form is bare (account, code entry, log in, reset) and off where the step
  already brings panels (method choice, email, ID, vouch). One card per screen.

A route may opt into `"evidence": true` to get one CI screenshot at 390px in
both themes even when the run finds nothing. Without it a zero-defect run
publishes one arbitrary overview per group, so the screens a reviewer came for
are never published at all — and a claim about a screen nobody has looked at is
not evidence.

`design/audit-routes.json` carries the auth screens and the state screens. A
session-gated entry names the role whose account actually sees that state — the
wizard, awaiting-review, resubmit and suspended screens are each audited as
their own user, so no entry can quietly measure the login page instead. Two
steps still cannot be reached from CI: `/signup/<slug>/account` and
`/signup/<slug>/account/verify` need the signup-draft cookie the email step
sets, and the audit config only navigates and clicks. They are reviewed in code
until an audit action can seed that draft.
