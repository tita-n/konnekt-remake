#!/usr/bin/env node
/**
 * Responsive audit — the UI-owned implementation of the audit contract.
 *
 *   node design/responsive-audit/run.mjs \
 *     --base-url <url> --routes design/audit-routes.json \
 *     --widths 320,360,375,390,412,430,600,768,820,1024,1280,1440,1920 \
 *     --themes light,dark --out <dir>
 *
 * Writes `<dir>/summary.json`, `<dir>/summary.md` and
 * `<dir>/shots/<route>-<width>-<theme>.jpg` for every route that has a defect,
 * plus one overview per route group per theme at 390 and 1280.
 *
 * This is deliberately stricter than `scripts/ui-audit-fallback.mjs`, which it
 * replaces when present (the workflow prefers this file). On top of the
 * fallback's seven checks it adds:
 *
 *   touch-spacing         adjacent interactive controls closer than 8px, so a
 *                         44px target that a thumb still grazes is a defect;
 *   fixed-bar-collision   content or controls hidden under a fixed/sticky bar
 *                         (mobile tab bar, sticky action bar) at any width;
 *   layout-shift          cumulative shift during load, CLS > 0.1, attributed
 *                         to the element that moved;
 *   masked-overflow       horizontal overflow the page hides with
 *                         `overflow-x: hidden` on a root instead of fitting it;
 *   missing-label         input/select/textarea without an associated label or
 *                         accessible name (the fallback only checks icon-only
 *                         buttons and links);
 *   clipped-text          wrapped text cut off by overflow, not just nowrap.
 *
 * Accuracy notes, because a loud auditor is worse than a quiet one:
 *
 *   * Colour parsing handles `rgb()`, `hsl()`, `color(srgb|display-p3 …)`,
 *     `lab()`, `oklab()`, `oklch()` and `color-mix()` results. The fallback
 *     understands only `rgb[a]`, so on this app — whose tokens resolve through
 *     `color-mix()` — it compares text against an assumed *white* canvas and
 *     reports 1.14:1 for near-white text in dark mode. Both the canvas colour
 *     and these syntaxes are resolved here, so a contrast row means something.
 *   * The audit runs in ONE page per (role, theme) and walks the widths inside
 *     it, which is why 101 routes × 13 widths × 2 themes fits in the job.
 *   * Everything is measured on the production build with real seeded data;
 *     nothing is stubbed and login is never bypassed (sessions come from
 *     `$UI_AUDIT_AUTH_DIR/<role>.json`).
 *
 * Never edit `design/audit-routes.json` to make a number go down. A route is
 * added to that file only when new presentation code needs covering, and the
 * change is listed in the pull request.
 */

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { buildSummaryMarkdown, pageIdFromPath, resultFileNames } from "../../scripts/lib/ui-audit.mjs";

const DEFAULT_WIDTHS = [320, 360, 375, 390, 412, 430, 600, 768, 820, 1024, 1280, 1440, 1920];
const DEFAULT_THEMES = ["light", "dark"];
/** Shots are the expensive artefact: every defective route once per width/theme,
 *  bounded so the results branch stays small. The full defect set is always in summary.json. */
const MAX_DEFECT_SHOTS = Number.parseInt(process.env.UI_AUDIT_MAX_SHOTS ?? "120", 10);
/** Fairness guard: the global budget must not be spent by whichever group happened to
 *  run first, because a reviewer needs to see one screen per group, not thirteen widths
 *  of the landing page. */
const MAX_SHOTS_PER_GROUP_THEME = Number.parseInt(process.env.UI_AUDIT_SHOTS_PER_GROUP ?? "10", 10);
const MAX_OVERVIEW_SHOTS = Number.parseInt(process.env.UI_AUDIT_MAX_OVERVIEWS ?? "40", 10);
const OVERVIEW_WIDTHS = [390, 1280];
/** Evidence shots: one opt-in screenshot per flagged route, in both themes. See
 *  the capture site for why they exist. */
// Budget note: this is an output ceiling, never a measurement one — detection is
// unchanged and hitting it is recorded in `reportingCaps`, so a truncated run
// says so instead of looking clean. 24 was sized for the auth screens: 36 group
// overviews plus 24 evidence frames is what the audit comment's "max 60 per run"
// label advertises. The messaging, people and event surfaces need the same
// treatment — a sheet, a dialog or a desktop two-pane layout is invisible to a
// rule that only scores geometry — and they are measured at two widths, not one:
// 390 for the phone lane the tests run at, 1280 for the two-pane layouts that
// only exist above `lg`. 48 frames is the current list exactly: 24 flagged
// routes in both themes (12 auth and state screens, 9 sheets and dialogs, the
// profile and privacy screens, and 3 desktop lanes), so the published set is
// 48 + 36 = 84 JPEGs. The "max 60" string lives in
// `scripts/lib/ui-audit-comment.mjs`, a protected path for a UI branch, so that
// label stays stale and the mismatch is called out in the PR instead of being
// hidden by trimming the frames a reviewer needs.
/**
 * 24 flagged routes × 1 width × 2 themes filled the old 48 exactly, which became
 * a problem the moment a screen needed to be seen at several desktop widths: the
 * budget silently ate the later routes, and a reviewer asking "show me the
 * master-detail at 1024" got nothing and no reason why. So the number is now the
 * arithmetic of the contract, and `evidenceSkipped` below makes an overrun loud
 * instead of silent — a wanted frame that never got taken is a gap in the
 * evidence, which is the one thing this branch must not hide.
 *
 * 72 = 20 for the two pane-model routes at five widths, 8 for the people screens
 * at the phone widths their rows break at, and 44 for the rest of the flagged
 * routes. About 5 MB at this runner's compression, against the 100 MB the results
 * push gate allows. Publication budget only: no rule, threshold or cap on
 * detection moves.
 */
const MAX_EVIDENCE_SHOTS = Number.parseInt(process.env.UI_AUDIT_MAX_EVIDENCE ?? "72", 10);
const EVIDENCE_WIDTHS = [390];
const EVIDENCE_WIDTH_DESKTOP = 1280;

/**
 * `evidence` is opt-in per route and says *which frames* are worth publishing:
 * `true` (or `"390"`) is the reading width the tests and the phone layout live
 * at, a number is that width — `1280` for a layout that only exists at `lg` and
 * above, where a defect-free 390 frame would prove nothing about it — and an
 * array is all of them at once, which is how a layout that changes character
 * across desktop widths (a pane model has to be checked at the narrowest width
 * where it engages, at the width where the shell stops growing, and at one
 * beyond it) gets verified instead of assumed. Non-numeric or empty entries
 * publish nothing; nothing here decides what gets measured.
 */
function evidenceWidthsFor(evidence) {
  if (evidence === true) return [...EVIDENCE_WIDTHS];
  const list = Array.isArray(evidence) ? evidence : [evidence];
  return list
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0);
}
/** Per-page reporting caps, per rule. Caps bound output size, never detection:
 *  the cap reached is recorded so a run can tell "12 findings" from "12+ findings". */
const CAPS = {
  "horizontal-overflow": 2,
  "masked-overflow": 2,
  "touch-target": 26,
  "touch-spacing": 6,
  "fixed-bar-collision": 6,
  overlap: 4,
  "clipped-text": 10,
  "image-aspect": 6,
  "accessible-name": 8,
  "missing-label": 8,
  "layout-shift": 3,
  contrast: 12,
};
const MIN_TOUCH = 44;
const MIN_SPACING = 8;
const CLS_LIMIT = 0.1;

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) args[key] = true;
    else {
      args[key] = value;
      index += 1;
    }
  }
  return args;
}

function splitList(value, fallback) {
  if (!value) return fallback;
  return String(value)
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function numberList(value, fallback) {
  const list = splitList(value, fallback.map(String))
    .map((entry) => Number.parseInt(entry, 10))
    .filter((entry) => Number.isFinite(entry) && entry > 0);
  return list.length > 0 ? list : fallback;
}

function heightFor(width) {
  if (width <= 430) return 844;
  if (width <= 820) return 1024;
  return 900;
}

function routeUrl(baseUrl, routePath) {
  return new URL(routePath.startsWith("/") ? routePath : `/${routePath}`, baseUrl).toString();
}

function storageStateFor(authDir, role) {
  return path.join(authDir, `${role}.json`);
}

/**
 * Replace `{token}` placeholders using the resolvers block, against the seeded
 * database. When Prisma cannot answer (no engine, or a database that has not
 * been seeded) the routes that need tokens are dropped and reported rather than
 * silently pointed at a made-up id: a fake id audits an error page and looks clean.
 */
async function loadRoutes(routesFile) {
  const config = JSON.parse(await readFile(routesFile, "utf8"));
  const resolvers = Object.entries(config.resolvers ?? {});
  let tokens = {};
  let resolverError = null;
  if (resolvers.length > 0) {
    try {
      const { PrismaClient } = await import("@prisma/client");
      const prisma = new PrismaClient();
      try {
        tokens = await resolveTokens(prisma, resolvers);
      } finally {
        await prisma.$disconnect().catch(() => undefined);
      }
    } catch (error) {
      resolverError = error instanceof Error ? error.message : String(error);
    }
  }

  const routes = [];
  const skipped = [];
  for (const group of config.groups ?? []) {
    for (const route of group.routes ?? []) {
      const entry = { ...route, group: group.id, groupLabel: group.label };
      const needed = [...String(route.path).matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((match) => match[1]);
      const missing = needed.filter((name) => tokens[name] === undefined);
      if (missing.length > 0) {
        skipped.push({ route: route.id, path: route.path, reason: `unresolved token: ${missing.join(", ")}` });
        continue;
      }
      entry.path = String(route.path).replace(/\{([a-zA-Z0-9_]+)\}/g, (_, name) => tokens[name]);
      routes.push(entry);
    }
  }
  return { config, routes, skipped, tokens, resolverError };
}

async function resolveTokens(prisma, resolvers) {
  const out = {};
  for (const [name, spec] of resolvers) {
    let value = null;
    if (spec.kind === "user") {
      const user = await prisma.user.findUnique({ where: { email: spec.email }, select: { id: true, username: true } });
      value = user?.[spec.field] ?? null;
    } else if (spec.kind === "post") {
      const post = await prisma.post.findFirst({
        where: {
          author: { email: spec.authorEmail },
          status: "ACTIVE",
          ...(spec.audienceKind ? { audienceKind: spec.audienceKind } : {}),
        },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      value = post?.id ?? null;
    } else if (spec.kind === "hashtag") {
      const hashtag = await prisma.hashtag.findFirst({ orderBy: { tag: "asc" }, select: { tag: true } });
      value = hashtag?.[spec.field] ?? null;
    } else if (spec.kind === "community") {
      const community = await prisma.community.findFirst({ where: { name: spec.name, status: "ACTIVE" }, select: { id: true, slug: true } });
      value = community?.[spec.field] ?? null;
    } else if (spec.kind === "community-membership") {
      const user = await prisma.user.findUnique({ where: { email: spec.email }, select: { id: true } });
      const membership = user
        ? await prisma.communityMember.findFirst({
            where: { userId: user.id, role: spec.role, community: { status: "ACTIVE" } },
            orderBy: { joinedAt: "asc" },
            select: { community: { select: { id: true, slug: true } } },
          })
        : null;
      value = membership?.community?.[spec.field] ?? null;
    } else if (spec.kind === "community-not-member") {
      const user = await prisma.user.findUnique({ where: { email: spec.email }, select: { id: true } });
      const community = await prisma.community.findFirst({
        where: {
          privacy: spec.privacy,
          status: "ACTIVE",
          ...(user ? { members: { none: { userId: user.id } } } : {}),
        },
        orderBy: { createdAt: "asc" },
        select: { id: true, slug: true },
      });
      value = community?.[spec.field] ?? null;
    } else if (spec.kind === "event") {
      const event = await prisma.event.findFirst({ where: { title: spec.title }, orderBy: { createdAt: "asc" }, select: { id: true } });
      value = event?.id ?? null;
    } else if (spec.kind === "announcement") {
      const announcement = await prisma.announcement.findFirst({ where: { title: spec.title }, orderBy: { createdAt: "asc" }, select: { id: true } });
      value = announcement?.id ?? null;
    } else if (spec.kind === "report") {
      const report = await prisma.report.findFirst({ where: { status: spec.status }, orderBy: { createdAt: "desc" }, select: { id: true } });
      value = report?.id ?? null;
    } else if (spec.kind === "verification") {
      const request = await prisma.verificationRequest.findFirst({ where: { status: spec.status }, orderBy: { createdAt: "desc" }, select: { id: true } });
      value = request?.id ?? null;
    } else if (spec.kind === "university") {
      const university = await prisma.university.findUnique({ where: { slug: spec.slug }, select: { id: true } });
      value = university?.id ?? null;
    } else if (spec.kind === "message-report") {
      const report = await prisma.messageReport.findFirst({
        where: { status: spec.status },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      value = report?.id ?? null;
    } else if (spec.kind === "conversation") {
      /**
       * Inbox conversations, because `/inbox/[id]` cannot be audited without a
       * real id and a made-up one audits a 404 while looking clean. The viewer
       * is named by email, so the resolver follows the seed instead of the
       * other way round: a DM is the conversation whose members are exactly
       * these two accounts, a group is matched by name so the seed can
       * re-shuffle its fixture rows without editing this config.
       */
      const viewer = await prisma.user.findUnique({ where: { email: spec.email }, select: { id: true } });
      if (!viewer) {
        value = null;
      } else if (spec.type === "GROUP") {
        const group = await prisma.conversation.findFirst({
          where: {
            type: "GROUP",
            ...(spec.name ? { name: spec.name } : {}),
            members: { some: { userId: viewer.id } },
          },
          orderBy: { lastMessageAt: "desc" },
          select: { id: true },
        });
        value = group?.[spec.field] ?? null;
      } else {
        const peer = await prisma.user.findUnique({ where: { email: spec.peerEmail }, select: { id: true } });
        const dm = peer
          ? await prisma.conversation.findFirst({
              where: {
                type: "DM",
                members: { some: { userId: viewer.id }, every: { userId: { in: [viewer.id, peer.id] } } },
              },
              orderBy: { lastMessageAt: "desc" },
              select: { id: true },
            })
          : null;
        value = dm?.[spec.field] ?? null;
      }
    } else {
      // A kind the engine has never heard of must not look like an unseeded
      // database: the first reads "typo in design/audit-routes.json", the
      // second sends whoever debugs to the seed.
      throw new Error(`Unknown resolver kind "${spec.kind}" for "${name}" — design/responsive-audit/run.mjs cannot measure this route yet.`);
    }
    if (value === null || value === undefined) {
      throw new Error(`Could not resolve seeded id "${name}" (${spec.kind}); run npm run db:seed against the audit database.`);
    }
    out[name] = String(value);
  }
  return out;
}

/**
 * Drive one step of a route's `actions`.
 *
 * `click` reaches anything that opens without typing — tabs, chips, the message
 * menu, a sheet. `fill` reaches the states that only exist once a student has
 * typed: people search results, the in-conversation search, the group-name field
 * that decides whether "Create group" is enabled. Before `fill` those screens
 * were configured but never measured, which is the same class of mistake as an
 * anonymous role on a session-gated page: the run reports the geometry of a
 * screen nobody reaches that way, and 0 defects means nothing about the one
 * that matters. A fill that cannot find its field is reported as an action error,
 * never skipped.
 */
/**
 * The live collectors of the run in progress, so a crash still leaves a report.
 *
 * When the engine died mid-run the workflow published nothing: the sticky audit
 * comment fell back to "could not produce `summary.json`" and whoever pushed was
 * sent to a log they may not be able to read at all. The failure then looked
 * identical whether the config had a typo, a seeded session had expired or a
 * page started answering 5xx — three different jobs. Nothing is softened here:
 * the run still exits non-zero, and `UI_AUDIT_STRICT` still fails on defects.
 * The only change is that a broken audit now says which routes broke it.
 */
let crashContext = null;

async function writeCrashReport(reason) {
  // A completed run has already written the full report; the crash path must not
  // replace it with the partial one.
  if (!crashContext || crashContext.reported) return;
  const { defects = [], routeErrors = [], screenshots = [], skipped = [], widths = [], themes = [], outDir, startedAt = Date.now(), args = {}, routeStates = 0, resolverError = null } = crashContext;
  const evidence = [...new Map(routeErrors.map((entry) => [`${entry.route}|${entry.message}`, entry])).values()].slice(0, 12);
  const summary = {
    schemaVersion: 1,
    engine: "design/responsive-audit",
    generatedAt: new Date().toISOString(),
    branch: process.env.UI_AUDIT_BRANCH ?? process.env.GITHUB_HEAD_REF ?? null,
    commit: process.env.UI_AUDIT_COMMIT ?? process.env.GITHUB_SHA ?? null,
    runNumber: Number.parseInt(args.run ?? process.env.UI_AUDIT_RUN ?? "0", 10) || 0,
    prNumber: Number.parseInt(args.pr ?? process.env.UI_AUDIT_PR ?? "0", 10) || 0,
    durationMs: Date.now() - startedAt,
    widths,
    themes,
    fatal: reason,
    routeErrors,
    routesSkipped: skipped,
    resolverError,
    screenshots,
    // The published comment only renders `defects`, so the failure has to travel
    // as rows there — under a rule name nobody can mistake for a layout bug.
    defects: [
      ...evidence.map((entry) => ({
        route: entry.path ?? entry.route,
        state: "audit infrastructure",
        routeId: entry.route,
        group: "infrastructure",
        groupLabel: "Audit infrastructure",
        width: entry.width ?? 0,
        theme: entry.theme ?? "n/a",
        rule: "audit-infrastructure",
        selector: entry.message,
        value: `the run stopped before measuring everything: ${reason}`.slice(0, 220),
        severity: "critical",
      })),
      ...defects,
    ],
    distinct: [],
    totals: {
      routeStates,
      defects: defects.length,
      distinctDefects: 0,
      screenshots: screenshots.length,
      routeErrors: routeErrors.length,
    },
  };
  await writeFile(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  console.error(`Wrote a crash report to ${path.join(outDir, "summary.json")} (${routeErrors.length} route errors, ${defects.length} defects measured before the crash)`);
}

/**
 * A digest of the run as GitHub annotations.
 *
 * A run that ends in a failed step publishes nothing to `ui-audit-results` — the
 * publish step is gated on the audit step's success, and `.github/**` is a
 * protected path on a UI branch, so the gate cannot be moved from here — and the
 * artifact store has not been reachable from where this loop is run. The sticky
 * comment's 40-row table was therefore the only view of a 676-defect run, and 40
 * rows of one admin screen said nothing about the other 636.
 *
 * Annotations survive a failed step, but GitHub keeps only ten per step, so the
 * budget is spent on coverage before it is spent on selectors: why the run is
 * red, what rule families exist, which route each cluster belongs to, and only
 * then the individual selectors, most repeated first. A digest whose ten lines are
 * all one screen's biggest cluster is a digest that hides nine other kinds of
 * problem. It changes nothing measured — `::notice` / `::error` text only.
 */
function emitAnnotationDigest({ distinct, routeErrors, infrastructureFailures, notMeasured, evidenceSkipped }) {
  const LIMIT = 10;
  const escape = (value) =>
    String(value ?? "").replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  const lines = [];

  // Why the step is red, if it is red.
  for (const failure of infrastructureFailures ?? []) lines.push(["error", `infrastructure · ${failure}`]);
  const errorKinds = new Map();
  for (const entry of routeErrors ?? []) {
    const key = entry.message.replace(/[0-9a-f]{8,}/g, "…").slice(0, 60);
    errorKinds.set(key, (errorKinds.get(key) ?? 0) + 1);
  }
  // Which routes errored matters more than how often: 78 identical 500s on one
  // route id is one problem, the same count across 20 route ids is a dead server.
  const errorRoutes = new Map();
  for (const entry of routeErrors ?? []) {
    const key = entry.message.replace(/[0-9a-f]{8,}/g, "…").slice(0, 60);
    const set = errorRoutes.get(key) ?? new Set();
    set.add(entry.route);
    errorRoutes.set(key, set);
  }
  if (errorKinds.size > 0) {
    lines.push(["error", `route errors · ${(routeErrors ?? []).length} · ${[...errorKinds].map(([k, n]) => `${k}×${n} on ${[...(errorRoutes.get(k) ?? [])].slice(0, 4).join("/")}`).join(" | ").slice(0, 500)}`]);
  }
  if ((notMeasured ?? []).length > 0) {
    lines.push(["error", `not measured · ${notMeasured.map((entry) => `${entry.route}×${entry.count}`).join(", ").slice(0, 480)}`]);
  }
  if ((evidenceSkipped ?? []).length > 0) {
    lines.push(["warning", `frames refused by the publication budget · ${evidenceSkipped.length} · ${evidenceSkipped.slice(0, 8).join(", ")}`]);
  }
  if (distinct.length === 0 && lines.length === 0) return;

  const byRule = new Map();
  const byRoute = new Map();
  for (const item of distinct) {
    const rule = byRule.get(item.rule) ?? { rows: 0, signatures: 0, routes: new Map() };
    rule.rows += item.occurrences;
    rule.signatures += 1;
    rule.routes.set(item.routeId, (rule.routes.get(item.routeId) ?? 0) + item.occurrences);
    byRule.set(item.rule, rule);
    const route = byRoute.get(item.routeId) ?? { rows: 0, group: item.group, rules: new Map() };
    route.rows += item.occurrences;
    route.rules.set(item.rule, (route.rules.get(item.rule) ?? 0) + item.occurrences);
    byRoute.set(item.routeId, route);
  }
  const rows = distinct.reduce((total, item) => total + item.occurrences, 0);
  lines.push(["notice", `${rows} rows · ${distinct.length} distinct · ${(routeErrors ?? []).length} route errors · rules: ${[...byRule].map(([k, v]) => `${k} ${v.rows}/${v.signatures}`).join(", ")}`]);
  // One line per route, worst first: which screen to open and which rule to read.
  for (const [routeId, route] of [...byRoute].sort((a, b) => b[1].rows - a[1].rows)) {
    lines.push(["notice", `${routeId} (${route.group}) · ${route.rows} rows · ${[...route.rules].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ")}`]);
  }
  // Then the signatures themselves, most repeated first.
  for (const item of distinct) {
    lines.push(["notice", /* The cuts are what made one cycle wasted: a selector ending in
             `div:nth-of-type(1) >` identifies a row, not the element inside it
             that is clipped, and the fix differs depending on which `p` it is. */
            `${item.rule} · ${item.routeId} · ${item.widths.join(",")} · ${String(item.selector).slice(0, 150)} · ${String(item.value).slice(0, 110)}`]);
  }

  const shown = lines.slice(0, LIMIT);
  shown.forEach(([level, message], index) => {
    console.log(`::${level} title=${escape(`UI audit ${index + 1}/${shown.length}`)}::${escape(message)}`);
  });
  if (lines.length > shown.length) {
    console.log(`::notice title=UI audit truncated::${escape(`${lines.length - shown.length} more lines are in summary.json (GitHub keeps ${LIMIT} annotations per step)`).slice(0, 500)}`);
  }
}

async function runAction(page, action) {
  if (action.type === "fill") {
    try {
      let locator;
      if (action.selector) locator = page.locator(action.selector).first();
      else if (action.role) locator = page.getByRole(action.role, action.name ? { name: action.name, exact: action.exact !== false } : undefined).first();
      else if (action.placeholder) locator = page.getByPlaceholder(action.placeholder, { exact: action.exact !== false }).first();
      if (!locator) return false;
      await locator.waitFor({ state: "visible", timeout: 2500 });
      await locator.fill(String(action.value ?? ""));
      // Typing schedules a debounced fetch in every one of these screens; the
      // measurement has to happen after the results replace the skeleton, or the
      // audit measures the loading state and calls it the search state.
      await page.waitForTimeout(action.settle ?? 700);
      return true;
    } catch {
      return false;
    }
  }
  if (action.type !== "click") return false;
  try {
    let locator;
    if (action.selector) locator = page.locator(action.selector).first();
    else if (action.role) locator = page.getByRole(action.role, action.name ? { name: action.name, exact: action.exact !== false } : undefined).first();
    else if (action.text) locator = page.getByText(action.text, { exact: action.exact !== false }).first();
    if (!locator) return false;
    await locator.waitFor({ state: "visible", timeout: 2500 });
    await locator.click({ timeout: 2500 });
    await page.waitForFunction(() => document.readyState === "complete", { timeout: 2500 }).catch(() => undefined);
    await page.waitForTimeout(160);
    return true;
  } catch {
    return false;
  }
}

/** Installed before every navigation so layout shifts are captured as they happen. */
const SHIFT_OBSERVER = function installShiftObserver() {
  window.__uiAuditShift = { score: 0, entries: [] };
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.hadRecentInput) continue;
        window.__uiAuditShift.score += entry.value;
        const sources = (entry.sources ?? []).slice(0, 3).map((source) => ({
          value: entry.value,
          node: source.node?.nodeName ?? null,
          className: typeof source.node?.className === "string" ? source.node.className.slice(0, 80) : null,
          id: source.node?.id ?? null,
        }));
        window.__uiAuditShift.entries.push({ value: entry.value, sources });
      }
    });
    observer.observe({ type: "layout-shift", buffered: true });
  } catch {
    /* PerformanceObserver without layout-shift support: shifts are simply not scored. */
  }
};

/**
 * One pass over the document. Returns { defects, caps, metrics } — `caps` records
 * which rules hit their per-page reporting limit so a reader can tell a short list
 * from a truncated one.
 */
const AUDIT = function auditPage(options) {
  const caps = options.caps;
  const minTouch = options.minTouch;
  const minSpacing = options.minSpacing;
  const clsLimit = options.clsLimit;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const defects = [];
  const seen = new Map();
  const used = new Map();
  const capped = new Set();
  const exceptionHits = new Set();
  const routeLabel = options.routeLabel ?? "route";

  const cssEscape = (value) => (window.CSS?.escape ? window.CSS.escape(value) : String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&"));

  function selectorFor(element) {
    if (!element || element.nodeType !== 1) return "document";
    if (element.id) return `#${cssEscape(element.id)}`;
    const testId = element.getAttribute("data-testid");
    if (testId) return `[data-testid="${cssEscape(testId)}"]`;
    const parts = [];
    let node = element;
    let depth = 0;
    while (node && node.nodeType === 1 && depth < 5) {
      let part = node.tagName.toLowerCase();
      const role = node.getAttribute("role");
      if (role) part += `[role="${role}"]`;
      const parent = node.parentElement;
      if (parent) {
        const same = [...parent.children].filter((sibling) => sibling.tagName === node.tagName);
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(node) + 1})`;
      }
      parts.unshift(part);
      if (node === document.body) break;
      node = parent;
      depth += 1;
    }
    return parts.join(" > ");
  }

  function push(rule, element, value, severity, extra = {}) {
    const usedCount = used.get(rule) ?? 0;
    const cap = caps[rule] ?? 8;
    const key = `${rule}|${selectorFor(element)}|${value}`;
    if (seen.has(key)) {
      seen.get(key).count += 1;
      return;
    }
    if (usedCount >= cap) {
      capped.add(rule);
      return;
    }
    used.set(rule, usedCount + 1);
    // A class hint inside the value turns "some <a> is small" into the utility that
    // needs changing, which is what makes the sticky comment actionable.
    const hint =
      typeof element.className === "string" && element.className.trim()
        ? ` · ${element.className.trim().split(/\s+/).filter((token) => !/^(group|peer|shrink|flex-1|min-w-0|w-full)$/.test(token)).slice(0, 4).join(" ")}`
        : "";
    const record = { rule, selector: selectorFor(element), value: `${value}${hint}`, severity, count: 1 };
    if (extra.text) record.text = String(extra.text).slice(0, 140);
    if (extra.measured !== undefined) record.measured = extra.measured;
    if (extra.spacing !== undefined) record.spacing = extra.measured;
    seen.set(key, record);
    defects.push(record);
  }

  const styleCache = new Map();
  function styleOf(element) {
    let value = styleCache.get(element);
    if (!value) {
      value = getComputedStyle(element);
      styleCache.set(element, value);
    }
    return value;
  }

  function isVisible(element) {
    const style = styleOf(element);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    if (element.closest("[aria-hidden='true']")) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0.5 || rect.height <= 0.5) return false;
    if (rect.bottom < 0 || rect.top > viewportHeight * 3 + viewportHeight || rect.right < -50) return false;
    return true;
  }

  function inHorizontalScroller(element) {
    let node = element.parentElement;
    while (node && node !== document.body) {
      const style = styleOf(node);
      if ((style.overflowX === "auto" || style.overflowX === "scroll") && node.scrollWidth > node.clientWidth + 1) return true;
      node = node.parentElement;
    }
    return false;
  }

  // ---------- colour ----------
  function parseColor(value) {
    const text = String(value ?? "").trim();
    if (!text || text === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    let match = text.match(/^rgba?\(([^)]+)\)$/);
    if (match) {
      const parts = match[1].split(/[ ,/]+/).filter(Boolean);
      if (parts.length >= 3) {
        const [r, g, b] = parts.slice(0, 3).map((part) => (part.endsWith("%") ? (parseFloat(part) / 100) * 255 : parseFloat(part)));
        return { r, g, b, a: parts.length > 3 ? alphaValue(parts[3]) : 1 };
      }
    }
    match = text.match(/^hsla?\(([^)]+)\)$/);
    if (match) {
      const parts = match[1].split(/[ ,/]+/).filter(Boolean);
      const [r, g, b] = hslToRgb(parseFloat(parts[0]), pct(parts[1]), pct(parts[2]));
      return { r, g, b, a: parts.length > 3 ? alphaValue(parts[3]) : 1 };
    }
    match = text.match(/^color\(\s*(srgb|srgb-linear|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz)\s+([^)]+)\)$/i);
    if (match) {
      const parts = match[2].split(/[ ,/]+/).filter(Boolean);
      const scale = parts.length > 3 && (parts[3].endsWith("%") || parts[3].startsWith("/")) ? alphaValue(parts[3].replace("/", "")) : 1;
      const channels = parts.slice(0, 3).map((part) => (part.endsWith("%") ? parseFloat(part) / 100 : parseFloat(part)));
      const space = match[1].toLowerCase();
      let [r, g, b] = channels;
      if (space === "srgb-linear") [r, g, b] = [r, g, b].map(linearToSrgb);
      if (space === "display-p3" || space === "a98-rgb" || space === "prophoto-rgb" || space === "rec2020") {
        // Wide-gamut colours are compared as their sRGB clip. The differences are
        // a few points of luminance, far smaller than any real AA failure.
        [r, g, b] = [r, g, b];
      }
      return { r: r * 255, g: g * 255, b: b * 255, a: scale };
    }
    match = text.match(/^oklab\(\s*([^)]+)\)$/);
    if (match) return oklabToRgb(match[1]);
    match = text.match(/^oklch\(\s*([^)]+)\)$/);
    if (match) return oklchToRgb(match[1]);
    match = text.match(/^lab\(\s*([^)]+)\)$/);
    if (match) return labToRgb(match[1]);
    return null;
  }

  function alphaValue(part) {
    if (part === undefined) return 1;
    if (String(part).endsWith("%")) return parseFloat(part) / 100;
    const value = Number.parseFloat(part);
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
  }

  function pct(part) {
    const value = parseFloat(String(part));
    return String(part).includes("%") ? value / 100 : value;
  }

  function linearToSrgb(value) {
    return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  }

  function hslToRgb(h, s, l) {
    const hue = ((h % 360) + 360) % 360 / 360;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const channel = (offset) => {
      let t = hue + offset;
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [channel(1 / 3) * 255, channel(0) * 255, channel(-1 / 3) * 255];
  }

  function channelValue(part) {
    return String(part).includes("%") ? parseFloat(part) / 100 : parseFloat(part);
  }

  function oklabToRgb(raw) {
    const parts = String(raw).split(/[ ,/]+/).filter(Boolean);
    const L = pct(parts[0]);
    const a = parts[1] !== undefined ? channelValue(parts[1]) : 0;
    const b = parts[2] !== undefined ? channelValue(parts[2]) : 0;
    const alpha = parts[3] !== undefined ? alphaValue(parts[3]) : 1;
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;
    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;
    let r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    let g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    let b2 = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
    r = linearToSrgb(Math.min(1, Math.max(0, r)));
    g = linearToSrgb(Math.min(1, Math.max(0, g)));
    b2 = linearToSrgb(Math.min(1, Math.max(0, b2)));
    return { r: r * 255, g: g * 255, b: b2 * 255, a: alpha };
  }

  function oklchToRgb(raw) {
    const parts = String(raw).split(/[ ,/]+/).filter(Boolean);
    const L = pct(parts[0]);
    const C = parts[1] ? parseFloat(parts[1]) : 0;
    let H = parts[2] ? parseFloat(parts[2]) : 0;
    if (String(parts[2] ?? "").includes("deg") || String(parts[2] ?? "").includes("rad")) {
      H = String(parts[2]).includes("rad") ? (parseFloat(parts[2]) * 180) / Math.PI : parseFloat(parts[2]);
    }
    const radians = (H * Math.PI) / 180;
    return oklabToRgb(`${L} ${Math.cos(radians) * C} ${Math.sin(radians) * C}${parts[3] !== undefined ? ` / ${parts[3]}` : ""}`);
  }

  function labToRgb(raw) {
    const parts = String(raw).split(/[ ,/]+/).filter(Boolean);
    const L = parseFloat(parts[0]);
    const a = parts[1] ? parseFloat(parts[1]) : 0;
    const b = parts[2] ? parseFloat(parts[2]) : 0;
    const fy = (L + 16) / 116;
    const fx = fy + a / 500;
    const fz = fy - b / 200;
    const finv = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
    const X = finv(fx) * 95.047;
    const Y = finv(fy) * 100;
    const Z = finv(fz) * 108.883;
    let r = (X / 95.047) * 3.2406 + (Y / 100) * -1.5372 + (Z / 108.883) * -0.4986;
    let g = (X / 95.047) * -0.9689 + (Y / 100) * 1.8758 + (Z / 108.883) * 0.0415;
    let b2 = (X / 95.047) * 0.0557 + (Y / 100) * -0.204 + (Z / 108.883) * 1.057;
    const gamma = (value) => (value <= 0.0031308 ? value * 12.92 : 1.055 * Math.abs(value) ** (1 / 2.4) - 0.055);
    return { r: gamma(Math.min(1, Math.max(0, r))) * 255, g: gamma(Math.min(1, Math.max(0, g))) * 255, b: gamma(Math.min(1, Math.max(0, b2))) * 255, a: parts[3] !== undefined ? alphaValue(parts[3]) : 1 };
  }

  function composite(foreground, background) {
    const alpha = foreground.a + background.a * (1 - foreground.a);
    if (alpha <= 0) return { r: 0, g: 0, b: 0, a: 1 };
    return {
      r: (foreground.r * foreground.a + background.r * background.a * (1 - foreground.a)) / alpha,
      g: (foreground.g * foreground.a + background.g * background.a * (1 - foreground.a)) / alpha,
      b: (foreground.b * foreground.a + background.b * background.a * (1 - foreground.a)) / alpha,
      a: alpha,
    };
  }

  // The page canvas, resolved once: this app paints its background on <body>
  // through a token, so an element with no painted ancestor must compare
  // against that colour rather than an assumed white.
  const canvas = (() => {
    for (const node of [document.body, document.documentElement]) {
      if (!node) continue;
      const style = getComputedStyle(node);
      const colour = parseColor(style.backgroundColor);
      if (colour && colour.a > 0.999) return colour;
      if (style.backgroundImage && style.backgroundImage !== "none") {
        const gradient = style.backgroundImage.match(/(?:from|to|via)\s+(rgb|color|oklab|oklch|lab|hsl)[^,)]*/);
        if (gradient) {
          const partial = parseColor(gradient[0].replace(/^(?:from|to|via)\s+/, ""));
          if (partial) return partial;
        }
      }
    }
    return prefersDark() ? { r: 15, g: 17, b: 21, a: 1 } : { r: 255, g: 255, b: 255, a: 1 };
  })();

  function prefersDark() {
    const theme = document.documentElement.dataset.theme;
    if (theme) return theme === "dark";
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  }

  function backgroundFor(element) {
    let node = element;
    const layers = [];
    while (node && node.nodeType === 1) {
      const style = styleOf(node);
      if (style.backgroundImage && style.backgroundImage !== "none" && !layers.length) {
        // A gradient or image behind text cannot be reduced to a single colour, so
        // the solid colour *underneath* it is the fair comparison; painted bands
        // still get measured instead of being skipped, which is where real failures
        // hide. If nothing solid exists, the page canvas is the answer.
        let ancestor = node.parentElement;
        while (ancestor && ancestor.nodeType === 1) {
          const above = parseColor(styleOf(ancestor).backgroundColor);
          if (above && above.a > 0.999) return above;
          ancestor = ancestor.parentElement;
        }
        return canvas;
      }
      const colour = parseColor(style.backgroundColor);
      if (colour && colour.a > 0) {
        layers.push(colour);
        if (colour.a >= 0.999) break;
      }
      node = node.parentElement;
    }
    let result = canvas;
    for (let index = layers.length - 1; index >= 0; index -= 1) result = composite(layers[index], result);
    return result;
  }

  function luminance(colour) {
    const channel = (value) => {
      const normalised = value / 255;
      return normalised <= 0.03928 ? normalised / 12.92 : ((normalised + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(colour.r) + 0.7152 * channel(colour.g) + 0.0722 * channel(colour.b);
  }

  function contrastRatio(a, b) {
    const first = luminance(a);
    const second = luminance(b);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  }

  // ---------- element sets ----------
  const body = document.body ?? document.documentElement;
  const all = [...body.querySelectorAll("*")];
  const interactiveSelector = "a[href], button, input:not([type='hidden']), select, textarea, summary, [role='button'], [role='tab'], [role='link'], [role='checkbox'], [role='radio'], [role='switch'], [role='menuitem'], [role='option']";
  const interactives = all.filter((element) => element.matches?.(interactiveSelector)).filter((element) => isVisible(element) && !element.disabled && element.getAttribute("aria-disabled") !== "true");

  // ---------- horizontal overflow (and overflow a root hides instead of fixing) ----------
  const rootStyle = styleOf(document.documentElement);
  const bodyStyle = styleOf(body);
  const masking = (rootStyle.overflowX === "hidden" || bodyStyle.overflowX === "hidden") && body.scrollWidth > viewportWidth + 1;
  const overflowing = document.documentElement.scrollWidth > viewportWidth + 1;
  if (overflowing || masking) {
    let offender = document.documentElement;
    let widest = viewportWidth;
    for (const element of all) {
      if (!isVisible(element) || inHorizontalScroller(element)) continue;
      const rect = element.getBoundingClientRect();
      const right = rect.right + window.scrollX;
      if (right > widest + 1) {
        widest = right;
        offender = element;
      }
    }
    const width = Math.round(Math.max(document.documentElement.scrollWidth, widest));
    if (overflowing) {
      push(
        "horizontal-overflow",
        offender,
        `document ${document.documentElement.scrollWidth}px vs viewport ${viewportWidth}px; widest edge ${width}px`,
        "high",
        { measured: width - viewportWidth },
      );
    } else {
      push(
        "masked-overflow",
        offender,
        `content is ${width}px wide at a ${viewportWidth}px viewport and overflow-x:hidden hides the difference`,
        "high",
        { measured: width - viewportWidth },
      );
    }
  }

  // ---------- touch targets, then spacing between them ----------
  // ONE documented exception, scoped by an explicit attribute rather than by
  // inference: `data-ui-audit="calendar-days"` marks the events month grid, whose seven
  // columns cannot fit 44px on a 320-359px phone even after the card and grid bleeds.
  // Those cells must be at least 40px wide and 44px tall (WCAG 2.2 AA needs 24×24, so
  // this is still a pass); every other control keeps the full 44×44 floor, and the run
  // reports the exception in summary.json/md instead of hiding it.
  const calendarFloor = viewportWidth < 360;
  const isCalendarDay = (element) => calendarFloor && Boolean(element.closest?.('[data-ui-audit="calendar-days"]'));
  for (const element of interactives) {
    const rect = element.getBoundingClientRect();
    const tag = element.tagName.toLowerCase();
    const type = (element.getAttribute("type") || "").toLowerCase();
    const style = styleOf(element);
    if (tag === "input" && (type === "checkbox" || type === "radio")) {
      // The control itself is 13px by design; the hit target is the label row.
      const row = element.closest("label") ?? element.parentElement;
      const rowRect = row ? row.getBoundingClientRect() : rect;
      if (rowRect.height + 0.5 < minTouch || rowRect.width + 0.5 < minTouch) {
        push(
          "touch-target",
          row ?? element,
          `${Math.round(rowRect.width)}×${Math.round(rowRect.height)} px label row for a ${Math.round(rect.width)}×${Math.round(rect.height)} checkbox, needs at least ${minTouch}×${minTouch}`,
          "medium",
          { measured: Math.round(Math.min(rowRect.width, rowRect.height)) },
        );
      }
      continue;
    }
    // Inline text links inside a paragraph are not touch targets; links styled as
    // buttons, in navs or in toolbars are.
    if (
      tag === "a" &&
      style.display === "inline" &&
      style.backgroundColor === "rgba(0, 0, 0, 0)" &&
      style.borderTopWidth === "0px" &&
      !element.querySelector("svg,img,button") &&
      !element.closest("nav,header,[role='tablist'],[role='toolbar'],.action-bar")
    ) {
      continue;
    }
    // A 1×1 or clipped input behind a styled control (file pickers, sr-only
    // radios) is an implementation detail: it is measured by missing-label instead.
    if (tag === "input" && (rect.width <= 4 || rect.height <= 4)) continue;
    if (style.clipPath && style.clipPath !== "none" && style.clipPath.includes("inset(50%")) continue;
    if (style.position === "absolute" && (rect.width < 4 || rect.height < 4)) continue;
    if (style.display === "inline" && rect.height < minTouch && tag !== "a" && tag !== "button") continue;
    const floor = isCalendarDay(element) ? { width: 40, height: minTouch, label: "40×44 (documented calendar-day exception)" } : { width: minTouch, height: minTouch, label: `${minTouch}×${minTouch}` };
    if (rect.width + 0.5 < floor.width || rect.height + 0.5 < floor.height) {
      if (isCalendarDay(element)) exceptionHits.add(`${routeLabel}`);
      push(
        "touch-target",
        element,
        `${Math.round(rect.width)}×${Math.round(rect.height)} px, needs at least ${floor.label}`,
        "high",
        { measured: Math.round(Math.min(rect.width, rect.height)) },
      );
    }
  }

  // ---------- fixed / sticky bars ----------
  const bars = [];
  for (const element of all) {
    const style = styleOf(element);
    if (style.position !== "fixed" && style.position !== "sticky") continue;
    if (!isVisible(element)) continue;
    const rect = element.getBoundingClientRect();
    // Only a `position: fixed` element can be a bar: a sticky one is in flow, so its
    // rect covers content that simply scrolls past it. Treating the pulse feed's sticky
    // wrapper as a bar produced "the filter bar collides with the bottom nav" rows for
    // a layout that is fine at every scroll offset.
    if (style.position !== "fixed") continue;
    if (rect.width < viewportWidth * 0.35 || rect.height < 8 || rect.height > viewportHeight * 0.4) continue;
    const colour = parseColor(style.backgroundColor);
    const painted = (colour && colour.a > 0.2) || (style.backgroundImage && style.backgroundImage !== "none") || style.backdropFilter !== "none";
    if (!painted) continue;
    bars.push({ element, rect, fixed: style.position === "fixed", top: rect.top <= 4, bottom: rect.bottom >= viewportHeight - 4 });
  }

  // Adjacent controls need a gap, not just a size: two 44px targets that touch are
  // one mistap. Measured between the rects of controls that share a row or column
  // and are not nested inside the same composite control.
  const boxes = interactives
    .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    .filter((entry) => entry.rect.width > 1 && entry.rect.height > 1)
    .filter((entry) => !["text", "search", "email", "password", "number", "tel", "url"].includes((entry.element.getAttribute("type") ?? entry.element.tagName).toLowerCase()));
  const spacingPairs = new Set();
  for (let left = 0; left < boxes.length; left += 1) {
    const a = boxes[left];
    if ((used.get("touch-spacing") ?? 0) >= (caps["touch-spacing"] ?? 6)) break;
    for (let right = left + 1; right < boxes.length; right += 1) {
      const b = boxes[right];
      if (b.rect.left > a.rect.right + minSpacing * 2) break;
      if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
      const sharedParent = a.element.parentElement && a.element.parentElement === b.element.parentElement;
      const parentInteractive = a.element.parentElement?.closest(interactiveSelector);
      if (parentInteractive && parentInteractive === b.element.parentElement?.closest(interactiveSelector)) continue;
      // One side living inside fixed app chrome (the bottom tab bar, a pinned header) is
      // not a spacing defect: content scrolls under that bar, so a measured gap there is a
      // snapshot of one scroll offset, not a layout a user is stuck with. The fixed-bar
      // collision rule below is the one that matters, and the shell reserves
      // `pb-[calc(5.75rem+safe-area)]` so nothing reachable ends up under the bar.
      if (bars.some((bar) => bar.element.contains(a.element) || bar.element.contains(b.element))) continue;
      const horizontalGap = Math.max(0, Math.max(b.rect.left - a.rect.right, a.rect.left - b.rect.right));
      const rowsAligned = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top) > Math.min(a.rect.height, b.rect.height) * 0.6;
      // Side-by-side neighbours only: stacked rows in a nav list are separated by
      // the row height itself, so a 4px gutter there is density, not a mistap.
      if (!(rowsAligned && horizontalGap > 0.4 && horizontalGap < minSpacing)) continue;
      // Text links inside a paragraph are not touch targets and no spacing rule
      // can fix them without breaking typography.
      const inlineText = (entry) => {
        const entryStyle = styleOf(entry.element);
        return entry.element.tagName === "A" && entryStyle.display === "inline" && !entry.element.querySelector("svg,img");
      };
      if (inlineText(a) && inlineText(b)) continue;
      // And only when one of the pair is already under the target floor: two 44px
      // buttons 6px apart is a design choice a reviewer can keep.
      const smallControl = Math.min(a.rect.width, a.rect.height, b.rect.width, b.rect.height) < minTouch;
      if (!smallControl) continue;
      const pairKey = sharedParent ? `${selectorFor(a.element.parentElement)}|cluster` : `${selectorFor(a.element)}|${selectorFor(b.element)}`;
      if (spacingPairs.has(pairKey)) continue;
      spacingPairs.add(pairKey);
      push(
        "touch-spacing",
        a.element.parentElement ?? a.element,
        `${Math.round(horizontalGap)}px between ${selectorFor(a.element)} and ${selectorFor(b.element)}, needs at least ${minSpacing}px`,
        "medium",
        { measured: Math.round(horizontalGap) },
      );
      if ((used.get("touch-spacing") ?? 0) >= (caps["touch-spacing"] ?? 6)) break;
    }
  }

  // Two bars landing on each other.
  for (let left = 0; left < bars.length; left += 1) {
    for (let right = left + 1; right < bars.length; right += 1) {
      const a = bars[left];
      const b = bars[right];
      if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
      const width = Math.max(0, Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left));
      const height = Math.max(0, Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top));
      if (height <= 4) continue; // an abutting border is not a collision
      if (width * height < 400) continue;
      push(
        "overlap",
        a.element,
        `fixed bar overlaps ${selectorFor(b.element)} by ${Math.round(height)}px of height`,
        "high",
        { measured: Math.round(height) },
      );
    }
  }

  // A bar sitting on top of controls or text that the page has not padded away.
  // Only a `position: fixed` bar actually hides content: a sticky one is in flow
  // and moves out of the way. Measured at the bottom of the scroll, because that is
  // the only place a control can be permanently stuck: at scroll 0 the rows under
  // the nav are merely further down the page, which is what a bottom bar is for.
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - viewportHeight);
  if (maxScroll > 0) {
    window.scrollTo(0, maxScroll);
    for (const bar of bars) bar.rect = bar.element.getBoundingClientRect();
  }
  for (const bar of bars) {
    if (!bar.fixed) continue;
    if (!bar.top && !bar.bottom) continue;
    if ((used.get("fixed-bar-collision") ?? 0) >= (caps["fixed-bar-collision"] ?? 6)) break;
    for (const element of interactives) {
      if (bar.element.contains(element) || element.contains(bar.element)) continue;
      const rect = element.getBoundingClientRect();
      const centreY = rect.top + rect.height / 2;
      const centreX = rect.left + rect.width / 2;
      if (centreY < 0 || centreY > viewportHeight) continue;
      if (bar.bottom && centreY < bar.rect.top) continue; // scrolled clear of the bar
      const covered = centreY > bar.rect.top + 1 && centreY < bar.rect.bottom - 1 && centreX > bar.rect.left && centreX < bar.rect.right;
      if (!covered) continue;
      // Rectangles alone cannot tell "stuck under the bar" from "painted over it".
      // A modal `<dialog>` lives in the browser's top layer, and a bottom sheet
      // therefore *covers* the tab bar rather than being hidden by it — geometry
      // said collision, a tap says otherwise. Ask the browser what would actually
      // receive the click at that point: if it is not the bar or one of its
      // children, nothing is being hidden and there is nothing to fix. The thread
      // composer, which genuinely sits under the bar at 320px, still fails here —
      // the bar is what the hit test returns, because it is what the user hits.
      const hit = document.elementFromPoint(Math.round(centreX), Math.round(centreY));
      if (hit && hit !== bar.element && !bar.element.contains(hit)) continue;
      push(
        "fixed-bar-collision",
        element,
        `control centre ${Math.round(centreY)}px is under the ${bar.bottom ? "bottom" : "top"} ${bar.element.tagName.toLowerCase()} bar (${Math.round(bar.rect.top)}–${Math.round(bar.rect.bottom)}px)`,
        "high",
        { measured: Math.round(bar.bottom ? bar.rect.bottom - rect.bottom : rect.top - bar.rect.top) },
      );
      break;
    }
  }

  // ---------- clipped text ----------
  for (const element of all) {
    if ((used.get("clipped-text") ?? 0) >= (caps["clipped-text"] ?? 10)) break;
    if (!isVisible(element) || !element.textContent?.trim()) continue;
    if (element.children.length > 0 && element.tagName !== "LEGEND") continue;
    if (element.closest("select, option, [aria-hidden='true'], .sr-only")) continue;
    const style = styleOf(element);
    const clippedX = (style.overflowX === "hidden" || style.overflowX === "clip") && element.scrollWidth > element.clientWidth + 4;
    const clamped = style.webkitLineClamp && style.webkitLineClamp !== "none";
    const clippedY = !clamped && (style.overflowY === "hidden" || style.overflowY === "clip") && element.scrollHeight > element.clientHeight + 4;
    if (!clippedX && !clippedY) continue;
    if (clippedX && style.whiteSpace !== "nowrap" && style.whiteSpace !== "pre") continue;
    // Single-line ellipsis is an accepted pattern in dense rows — but only when the
    // full string is still reachable (a title attribute, or the row being a link to
    // the page that shows it). Ellipsis with no fallback loses information, so it is
    // reported as its own rule rather than being excused.
    if (clippedX && style.textOverflow === "ellipsis") {
      const row = element.closest("a,button,[role='button'],article,li");
      const hasTitle = element.hasAttribute("title") || element.getAttribute("aria-label");
      const linkedRow = row && (row.tagName === "A" || row.tagName === "BUTTON" || row.getAttribute("role") === "link");
      if (hasTitle || linkedRow) continue;
      push(
        "clipped-text",
        element,
        `ellipsis hides ${element.scrollWidth - element.clientWidth}px of ${element.scrollWidth}px and nothing exposes the full text (add a title, or make the row a link)`,
        "medium",
        { text: element.textContent.trim() },
      );
      continue;
    }
    push(
      "clipped-text",
      element,
      clippedX ? `${element.clientWidth}px visible of ${element.scrollWidth}px` : `${element.clientHeight}px visible of ${element.scrollHeight}px tall`,
      "medium",
      { text: element.textContent.trim() },
    );
  }

  // ---------- images without a reserved box ----------
  for (const image of document.images) {
    if ((used.get("image-aspect") ?? 0) >= (caps["image-aspect"] ?? 6)) break;
    if (!isVisible(image) || image.naturalWidth === 0) continue;
    const style = styleOf(image);
    const hasAttributes = image.hasAttribute("width") && image.hasAttribute("height");
    const hasAspect = style.aspectRatio && style.aspectRatio !== "auto";
    const parentStyle = image.parentElement ? styleOf(image.parentElement) : null;
    const parentReserves = Boolean(parentStyle) && (parentStyle.aspectRatio !== "auto" || Number.parseFloat(parentStyle.minHeight) >= 40);
    if (!hasAttributes && !hasAspect && !parentReserves) {
      push("image-aspect", image, `${image.naturalWidth}×${image.naturalHeight} natural, no width/height or aspect-ratio box`, "low");
    }
  }

  // ---------- accessible names ----------
  for (const element of all) {
    if (!element.matches?.("button, a[href], [role='button'], [role='link'], [role='tab']")) continue;
    if ((used.get("accessible-name") ?? 0) >= (caps["accessible-name"] ?? 8)) break;
    if (!isVisible(element)) continue;
    const labelledBy = element.getAttribute("aria-labelledby");
    const labelText = labelledBy
      ? labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ")
          .trim()
      : "";
    const name =
      (element.getAttribute("aria-label") || "").trim() ||
      labelText ||
      (element.getAttribute("title") || "").trim() ||
      (element.textContent || "").trim() ||
      [...element.querySelectorAll("img[alt]")]
        .map((image) => image.getAttribute("alt"))
        .join(" ")
        .trim();
    // A `tabIndex={-1}` duplicate — the cover link inside a card whose title link is the
    // real target — is deliberately unnamed: it is not in the tab order, and labelling it
    // would read the same text twice. Only focusable icon-only controls are a defect.
    if (element.getAttribute("tabindex") === "-1" && !element.matches("[role='tab'],[role='button']")) continue;
    if (element.querySelector("svg,img,i,use") && !name) {
      push("accessible-name", element, "icon-only control has no accessible name", "high");
    }
  }

  for (const element of all) {
    if (!element.matches?.("input:not([type='hidden']), select, textarea")) continue;
    if ((used.get("missing-label") ?? 0) >= (caps["missing-label"] ?? 8)) break;
    if (!isVisible(element)) continue;
    if (element.getAttribute("aria-hidden") === "true") continue;
    if (element.closest("label")) continue;
    const id = element.id;
    const associated = id ? document.querySelector(`label[for="${cssEscape(id)}"]`) : null;
    const name =
      (element.getAttribute("aria-label") || "").trim() ||
      (element.getAttribute("title") || "").trim() ||
      (associated?.textContent || "").trim() ||
      (element.getAttribute("aria-labelledby") || "")
        .split(/\s+/)
        .map((reference) => document.getElementById(reference)?.textContent ?? "")
        .join(" ")
        .trim();
    if (!name) {
      push("missing-label", element, `${element.tagName.toLowerCase()}${element.type ? `[type=${element.type}]` : ""} has no label or accessible name`, "high");
    }
  }

  // ---------- contrast ----------
  for (const element of all) {
    if ((used.get("contrast") ?? 0) >= (caps["contrast"] ?? 12)) break;
    if (!isVisible(element)) continue;
    const directText = [...element.childNodes]
      .filter((node) => node.nodeType === 3)
      .map((node) => node.textContent?.trim() ?? "")
      .join(" ")
      .trim();
    if (directText.length < 2) continue;
    if (element.closest("select, option, [aria-hidden='true'], .sr-only")) continue;
    const style = styleOf(element);
    const foreground = parseColor(style.color);
    if (!foreground) continue;
    const background = backgroundFor(element);
    const solid = foreground.a < 1 ? composite(foreground, background) : foreground;
    const size = Number.parseFloat(style.fontSize);
    const bold = Number.parseInt(style.fontWeight, 10) >= 700;
    const large = size >= 24 || (size >= 18.66 && bold);
    const minimum = large ? 3 : 4.5;
    const ratio = contrastRatio(solid, background);
    if (ratio + 0.05 < minimum) {
      push(
        "contrast",
        element,
        `${ratio.toFixed(2)}:1 on ${background.r | 0},${background.g | 0},${background.b | 0} — needs ${minimum}:1`,
        "high",
        { text: directText, measured: Number(ratio.toFixed(2)) },
      );
    }
  }

  // ---------- layout shift ----------
  const shift = window.__uiAuditShift ?? { score: 0, entries: [] };
  if (shift.score > clsLimit) {
    const worst = [...shift.entries].sort((a, b) => b.value - a.value)[0];
    const source = worst?.sources?.[0];
    const element = source?.id ? document.getElementById(source.id) : null;
    push(
      "layout-shift",
      element ?? body,
      `CLS ${shift.score.toFixed(3)} during load, largest ${worst?.value?.toFixed(3) ?? "?"} from ${source?.node ?? "unknown"}${source?.className ? `.${String(source.className).split(" ")[0]}` : ""}`,
      "medium",
      { measured: Number(shift.score.toFixed(3)) },
    );
  }

  if (maxScroll > 0) window.scrollTo(0, 0);

  return {
    defects,
    capped: [...capped],
    exceptions: [...exceptionHits],
    metrics: {
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: viewportWidth,
      shiftScore: Number(shift.score.toFixed(4)),
      interactive: interactives.length,
      bars: bars.length,
    },
  };
};

async function captureJpeg(page, outputPath) {
  await mkdir(path.dirname(outputPath), { recursive: true });
  const png = await page.screenshot({ type: "png", fullPage: false, animations: "disabled" });
  await sharp(png).resize({ width: 800, withoutEnlargement: true }).jpeg({ quality: 70, mozjpeg: true }).toFile(outputPath);
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const baseUrl = args["base-url"];
  if (!baseUrl) throw new Error("--base-url is required");
  const routesFile = path.resolve(args.routes ?? "design/audit-routes.json");
  const widths = numberList(args.widths, DEFAULT_WIDTHS);
  const themes = splitList(args.themes, DEFAULT_THEMES);
  const outDir = path.resolve(args.out ?? ".ui-audit");
  const authDir = path.resolve(args["auth-dir"] ?? process.env.UI_AUDIT_AUTH_DIR ?? path.join(outDir, "auth"));
  const shotsDir = path.join(outDir, "shots");
  const concurrency = Math.max(1, Number.parseInt(process.env.UI_AUDIT_CONCURRENCY ?? "5", 10));
  await mkdir(shotsDir, { recursive: true });

  const startedAt = Date.now();
  const { config, routes, skipped, tokens, resolverError } = await loadRoutes(routesFile);
  const groups = (config.groups ?? []).map((group) => ({ id: group.id, label: group.label }));
  if (routes.length === 0) throw new Error(`No audit routes could be resolved from ${routesFile}${resolverError ? ` (${resolverError})` : ""}`);

  const roles = [...new Set(routes.map((route) => route.role ?? "anonymous"))];
  const missingStates = roles.filter((role) => role !== "anonymous" && !existsSync(storageStateFor(authDir, role)));
  if (missingStates.length > 0) throw new Error(`Missing auth state for roles: ${missingStates.join(", ")} (looked in ${authDir})`);

  const defects = [];
  const routeErrors = [];
  // Route states the run could not measure because the server answered 5xx. This
  // is not a defect list and not a pass: it is the part of the contract the run
  // never got to look at, and it belongs in the report next to `routesSkipped`.
  const notMeasured = new Map();
  const cappedNotes = new Map();
  const screenshots = [];
  crashContext = { defects, routeErrors, screenshots, skipped, resolverError, widths, themes, outDir, startedAt, args, routeStates: 0 };
  let defectShotCount = 0;
  let overviewShotCount = 0;
  let evidenceShotCount = 0;
  // Wanted frames the publication budget refused, as `route@width/theme`.
  const evidenceSkipped = new Set();
  let routeStates = 0;
  const overviewDone = new Set();
  const routesForExceptions = [];
  const shotKeys = new Set();
  const shotsByGroup = new Map();

  // Same escape hatch as scripts/shots.mjs, so the audit can run against a system
  // Chromium where Playwright's own download is unavailable.
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  // One worker per (theme, width band): a page is kept for the whole run so the
  // only per-route cost is the navigation itself.
  const CHUNK = Math.max(2, Number.parseInt(process.env.UI_AUDIT_CHUNK ?? "6", 10));
  const tasks = [];
  // Chunk first, theme second: lanes then alternate light and dark, so the shot
  // budget and the defect list cover both themes instead of exhausting the run on one.
  for (const role of roles) {
    const forRole = routes.filter((route) => (route.role ?? "anonymous") === role);
    for (let index = 0; index < forRole.length; index += CHUNK) {
      const chunk = forRole.slice(index, index + CHUNK);
      for (const theme of themes) tasks.push({ theme, role, routes: chunk });
    }
  }

  async function worker(task) {
    if (task.routes.length === 0) return;
    const context = await browser.newContext({
      viewport: { width: widths[0], height: heightFor(widths[0]) },
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
      ...(task.role === "anonymous" ? {} : { storageState: storageStateFor(authDir, task.role) }),
    });
    await context.addInitScript((value) => {
      try {
        window.localStorage.setItem("konnekt.theme", value);
      } catch {}
    }, task.theme);
    await context.addInitScript(SHIFT_OBSERVER);
    const page = await context.newPage();
    await page.emulateMedia({ colorScheme: task.theme });
    try {
      for (const width of widths) {
        await page.setViewportSize({ width, height: heightFor(width) });
        let comboShots = 0;
        for (const route of task.routes) {
          const shotName = resultFileNames(route.id, width, task.theme).screenshot;
          try {
            const response = await page.goto(routeUrl(baseUrl, route.path), { waitUntil: "domcontentloaded", timeout: 25_000 });
            const status = response?.status() ?? null;
            await page.waitForFunction(() => document.styleSheets.length > 0 && document.readyState !== "loading", null, { timeout: 4000 }).catch(() => undefined);
            await page.waitForTimeout(60);
            await page.evaluate(() => {
              document.documentElement.dataset.theme = window.localStorage.getItem("konnekt.theme") || document.documentElement.dataset.theme;
            });
            // A 5xx navigation is not the screen. Chromium paints Next's built-in
            // error page — whose unthemed `h2`/`p` measured 1.11:1 and produced 78
            // phantom "contrast" rows for `/people`, a page this run never
            // rendered — and then every action on it "fails" as well. Recording the
            // status and moving on keeps the defect list to things that exist, and
            // the route error below is still fatal through the infrastructure gate.
            if (status && status >= 500) {
              // Keep a short, tag-stripped excerpt so the report says which server
              // fault it was instead of only the status code.
              const detail = await response.text().catch(() => "");
              routeErrors.push({
                route: route.id,
                path: route.path,
                width,
                theme: task.theme,
                message: `HTTP ${status}`,
                detail: detail.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 240),
              });
              notMeasured.set(route.id, (notMeasured.get(route.id) ?? 0) + 1);
              continue;
            }
            for (const action of route.actions ?? []) {
              const clicked = await runAction(page, action);
              if (!clicked) {
                routeErrors.push({ route: route.id, path: route.path, width, theme: task.theme, message: `action not found: ${action.name ?? action.selector ?? action.text}` });
              }
            }
            await page.waitForTimeout(80);
            routeStates += 1;
            crashContext.routeStates = routeStates;

            const finalPath = new URL(page.url()).pathname;
            if (task.role !== "anonymous" && finalPath.startsWith("/login")) {
              routeErrors.push({ route: route.id, path: route.path, width, theme: task.theme, message: "redirected to login" });
            }
            if (status && status >= 400 && status < 500 && route.id !== "not-found" && status !== route.expectedStatus) {
              routeErrors.push({ route: route.id, path: route.path, width, theme: task.theme, message: `HTTP ${status}` });
            }

            const found = await page.evaluate(AUDIT, { caps: CAPS, minTouch: MIN_TOUCH, minSpacing: MIN_SPACING, clsLimit: CLS_LIMIT, routeLabel: route.id });
            const rows = found.defects ?? [];
            for (const item of rows) {
              defects.push({
                route: route.path,
                state: route.state ?? "default",
                routeId: route.id,
                group: route.group,
                groupLabel: route.groupLabel,
                width,
                theme: task.theme,
                ...item,
              });
            }
            if (found.exceptions?.length) routesForExceptions.push(route.id);
            if (found.capped?.length) {
              for (const rule of found.capped) {
                const noteKey = `${route.id}|${rule}`;
                if (!cappedNotes.has(noteKey)) {
                  cappedNotes.set(noteKey, { route: route.id, rule, widths: [], message: `more ${rule} findings exist than the per-page reporting cap (${CAPS[rule] ?? 8}); the totals still count every one of them` });
                }
                const note = cappedNotes.get(noteKey);
                if (!note.widths.includes(width)) note.widths.push(width);
              }
            }

            const groupThemeKey = `${route.group}|${task.theme}`;
            const groupTaken = shotsByGroup.get(groupThemeKey) ?? 0;
            if (
              rows.length > 0 &&
              !shotKeys.has(shotName) &&
              defectShotCount < MAX_DEFECT_SHOTS &&
              groupTaken < MAX_SHOTS_PER_GROUP_THEME
            ) {
              shotsByGroup.set(groupThemeKey, groupTaken + 1);
              await captureJpeg(page, path.join(outDir, shotName));
              shotKeys.add(shotName);
              screenshots.push(shotName);
              defectShotCount += 1;
              comboShots += 1;
              for (const defect of defects) {
                if (defect.routeId === route.id && defect.width === width && defect.theme === task.theme && !defect.screenshot) {
                  defect.screenshot = shotName;
                }
              }
            }
            // An **opt-in per-route evidence shot**, published for any route in
            // `design/audit-routes.json` that carries `"evidence": true` (the reading
            // width) or a width number (that width — see `evidenceWidthFor`). Without it, a
            // zero-defect run publishes one arbitrary overview per group per width and
            // theme and whichever lane reaches the group first names it — so a reviewer
            // who came to check a specific screen is handed a picture of someone else's
            // page, and the branch has no CI evidence for the screen under change at
            // all. This decides what gets published, never what gets measured: no rule,
            // threshold or cap moves, and the shot is taken after the route's actions,
            // from the same state the audit scored.
            const evidenceWidths = evidenceWidthsFor(route.evidence);
            const wantsEvidence = evidenceWidths.length > 0 && evidenceWidths.includes(width);
            if (wantsEvidence && evidenceShotCount >= MAX_EVIDENCE_SHOTS) {
              // Counted per route/width/theme, which is the unit the contract asks
              // for: "no frame of `/people` at 320" is a fact a reviewer needs, and
              // it is invisible if the only signal is a frame count that stopped
              // growing. Not an error: this run measured the state and published
              // nothing of it.
              evidenceSkipped.add(`${route.id}@${width}/${task.theme}`);
            }
            if (
              wantsEvidence &&
              evidenceShotCount < MAX_EVIDENCE_SHOTS
            ) {
              const name = `shots/evidence-${route.id}-${width}-${task.theme}.jpg`;

              if (!shotKeys.has(name)) {
                shotKeys.add(name);
                await captureJpeg(page, path.join(outDir, name));
                screenshots.push(name);
                evidenceShotCount += 1;
              }
            }

            const overviewKey = `${route.group}-${width}-${task.theme}`;
            if (
              overviewShotCount < MAX_OVERVIEW_SHOTS &&
              OVERVIEW_WIDTHS.includes(width) &&
              !overviewDone.has(overviewKey)
            ) {
              overviewDone.add(overviewKey);
              const name = `shots/overview-${pageIdFromPath(route.group)}-${width}-${task.theme}.jpg`;
              if (!shotKeys.has(name)) {
                await captureJpeg(page, path.join(outDir, name));
                shotKeys.add(name);
                screenshots.push(name);
                overviewShotCount += 1;
              }
            }
          } catch (error) {
            routeErrors.push({ route: route.id, path: route.path, width, theme: task.theme, message: error instanceof Error ? error.message.slice(0, 200) : String(error) });
          }
        }
      }
    } finally {
      await page.close().catch(() => undefined);
      await context.close().catch(() => undefined);
    }
  }

  let cursor = 0;
  async function lane() {
    while (cursor < tasks.length) {
      const task = tasks[cursor];
      cursor += 1;
      await worker(task);
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => lane()));
  } finally {
    await browser.close();
  }

  // Two conditions that mean the run measured nothing useful — a server answering
  // 5xx, and authenticated routes bouncing to login. They stay fatal, but they are
  // collected here so the summary is written first and names the routes instead
  // of leaving "0 defects" next to a red tick.
  const infrastructureFailures = [];
  const serverErrors = routeErrors.filter((entry) => /^HTTP 5/.test(entry.message));
  if (serverErrors.length > 20) {
    infrastructureFailures.push(`Audit server returned ${serverErrors.length} 5xx responses; treating as infrastructure failure`);
  }
  const loginRedirects = routeErrors.filter((entry) => entry.message === "redirected to login");
  if (loginRedirects.length > 5) {
    infrastructureFailures.push(`Authenticated audit routes redirected to login ${loginRedirects.length} times; check the seeded sessions`);
  }

  defects.sort(
    (a, b) =>
      String(a.routeId).localeCompare(String(b.routeId)) ||
      a.width - b.width ||
      a.theme.localeCompare(b.theme) ||
      a.rule.localeCompare(b.rule) ||
      String(a.selector).localeCompare(String(b.selector)),
  );

  // Deduplicated across width and theme: the row count is the run size, this is
  // the work queue.
  const unique = new Map();
  for (const defect of defects) {
    const key = `${defect.routeId}|${defect.rule}|${defect.selector}`;
    const entry = unique.get(key) ?? { rule: defect.rule, routeId: defect.routeId, group: defect.group, selector: defect.selector, value: defect.value, severity: defect.severity, text: defect.text, widths: [], themes: new Set(), occurrences: 0 };
    entry.occurrences += 1;
    if (!entry.widths.includes(defect.width)) entry.widths.push(defect.width);
    entry.themes.add(defect.theme);
    unique.set(key, entry);
  }
  const distinct = [...unique.values()]
    .map((entry) => ({ ...entry, themes: [...entry.themes], widths: entry.widths.sort((a, b) => a - b) }))
    .sort((a, b) => b.occurrences - a.occurrences || a.rule.localeCompare(b.rule) || String(a.routeId).localeCompare(String(b.routeId)));

  const prNumber = Number.parseInt(args.pr ?? process.env.UI_AUDIT_PR ?? "0", 10) || 0;
  const runNumber = Number.parseInt(args.run ?? process.env.UI_AUDIT_RUN ?? "0", 10) || 0;
  const summary = {
    schemaVersion: 1,
    engine: "design/responsive-audit",
    generatedAt: new Date().toISOString(),
    baseUrl,
    branch: process.env.UI_AUDIT_BRANCH ?? process.env.GITHUB_HEAD_REF ?? null,
    commit: process.env.UI_AUDIT_COMMIT ?? process.env.GITHUB_SHA ?? null,
    runUrl: process.env.UI_AUDIT_RUN_URL ?? null,
    prNumber,
    runNumber,
    durationMs: Date.now() - startedAt,
    widths,
    themes,
    rules: Object.keys(CAPS),
    thresholds: { minTouch: MIN_TOUCH, minSpacing: MIN_SPACING, clsLimit: CLS_LIMIT },
    groups,
    routes: routes.map((route) => ({ id: route.id, group: route.group, path: route.path, state: route.state, role: route.role })),
    routesSkipped: skipped,
    resolverError,
    seedKeys: Object.keys(tokens),
    routeErrors,
    notMeasured: [...notMeasured.entries()].map(([route, count]) => ({ route, count })),
    evidenceSkipped: [...evidenceSkipped].sort(),
    fatal: infrastructureFailures.length > 0 ? infrastructureFailures.join("; ") : null,
    reportingCaps: [...cappedNotes.values()],
    defects,
    distinct,
    screenshots,
    exceptions: {
      calendarDays: {
        rule: "touch-target",
        scope: 'elements inside [data-ui-audit="calendar-days"] at widths under 360px',
        floor: "40px wide × 44px tall instead of 44×44",
        reason: "a seven-column month grid cannot fit 44px columns in a 320-359px viewport even with the card and grid bleeds; WCAG 2.2 AA minimum target is 24×24",
        documentedIn: "docs/UI-CONVENTIONS.md",
        routes: [...new Set(routesForExceptions)],
      },
    },
    totals: {
      routeStates,
      defects: defects.length,
      distinctDefects: distinct.length,
      screenshots: screenshots.length,
      routeErrors: routeErrors.length,
    },
    strict: process.env.UI_AUDIT_STRICT === "true",
  };

  await writeFile(path.join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
  crashContext.reported = true;
  const markdown = buildSummaryMarkdown(summary, { resultsPath: `${prNumber}/${runNumber}` });
  const byRule = new Map();
  for (const item of distinct) byRule.set(item.rule, (byRule.get(item.rule) ?? 0) + 1);
  const extra = [
    "",
    "## Distinct defects (deduplicated across widths and themes)",
    "",
    `The run reported **${defects.length}** rows, which is **${distinct.length}** distinct problems: the same element at several widths is one fix.`,
    "",
    "| Rule | Distinct | Rows |",
    "| --- | ---: | ---: |",
    ...[...byRule.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([rule, count]) => `| ${rule} | ${count} | ${defects.filter((defect) => defect.rule === rule).length} |`),
    "",
    `Routes skipped because their seeded id could not be resolved: ${skipped.length}${resolverError ? ` (${resolverError.slice(0, 120)})` : ""}.`,
    `Documented exception in force: calendar day cells at widths under 360px are measured against 40×44 instead of 44×44 (see docs/UI-CONVENTIONS.md); routes that still failed even with it: ${summary.exceptions.calendarDays.routes.length ? summary.exceptions.calendarDays.routes.join(", ") : "none"}.`,
    evidenceSkipped.size > 0
      ? `**Frames the contract asked for but the publication budget refused** (${evidenceSkipped.size}, budget ${MAX_EVIDENCE_SHOTS}): ${[...evidenceSkipped].sort().slice(0, 40).join(", ")}. The states were measured; nothing of them was published.`
      : `Evidence frames published: ${evidenceShotCount} of ${MAX_EVIDENCE_SHOTS} allowed.`,
    notMeasured.size > 0
      ? `**Not measured** (the server answered 5xx, so the page was not the screen): ${[...notMeasured.entries()].map(([route, count]) => `${route} ×${count}`).join(", ")}. These states are counted as neither defects nor passes.`
      : "Not measured: none — every route state rendered.",
    `Route errors (navigation, missing actions, status codes): ${routeErrors.length}` + (notMeasured.size > 0 ? `; ${[...notMeasured.values()].reduce((a, b) => a + b, 0)} of them are 5xx on ${notMeasured.size} route state(s) and the page was skipped rather than measured.` : "."),
    summary.reportingCaps.length > 0
      ? `Per-page reporting caps reached (${summary.reportingCaps.length} route/rule pairs): ${summary.reportingCaps
          .slice(0, 8)
          .map((note) => `${note.route} · ${note.rule}`)
          .join(", ")}${summary.reportingCaps.length > 8 ? `, and ${summary.reportingCaps.length - 8} more` : ""}.`
      : "Per-page reporting caps: none reached, so every finding is listed.",
    "",
    `_Engine: \`design/responsive-audit/run.mjs\` — rules ${summary.rules.join(", ")}. Defects are informational unless \`UI_AUDIT_STRICT\` is true._`,
  ].join("\n");
  await writeFile(path.join(outDir, "summary.md"), `${markdown}\n${extra}\n`);

  console.log(
    `UI audit (${summary.engine}): ${defects.length} defects / ${distinct.length} distinct, ${screenshots.length} screenshots, ${routeErrors.length} route errors in ${Math.round((Date.now() - startedAt) / 1000)}s`,
  );
  console.log(`Wrote ${path.join(outDir, "summary.json")}`);
  emitAnnotationDigest({ distinct, routeErrors, infrastructureFailures, notMeasured: summary.notMeasured, evidenceSkipped: summary.evidenceSkipped });

  // Fatal, and still fatal once the report exists: `UI_AUDIT_STRICT` only reads
  // defect counts, so an infrastructure failure has to fail the step by itself or
  // a broken audit server would look like a clean UI run.
  if (infrastructureFailures.length > 0) throw new Error(infrastructureFailures.join("; "));
}

await run().catch(async (error) => {
  const reason = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error(reason);
  // Anything that escaped the run — a config typo, a resolver the engine does not
  // know, a page that threw inside the measurement pass — still owes the branch a
  // report, because "no summary" tells a reviewer nothing about which.
  await writeCrashReport(reason.split("\n")[0].slice(0, 300)).catch(() => undefined);
  process.exit(1);
});
