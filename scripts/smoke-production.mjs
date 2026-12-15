import { chromium } from "@playwright/test";
import { resolveTxt } from "node:dns/promises";
import { readFileSync } from "node:fs";

/**
 * Production smoke test. It talks only to the public production origin and
 * prints presence/absence facts, never configuration values or email contents.
 *
 * Required: SMOKE_BASE_URL (or argv[2]).
 * Optional: SMOKE_TEST_EMAIL / SMOKE_TEST_PASSWORD for the cookie check,
 *           SMOKE_PUBLIC_POST_PATH, SMOKE_PRIVATE_MARKER,
 *           SMOKE_EMAIL_DOMAIN + SMOKE_DKIM_SELECTOR for DNS readiness,
 *           SMOKE_EXPECTED_HOST (default: the host in SMOKE_BASE_URL).
 */
const baseUrl = (process.argv[2] || process.env.SMOKE_BASE_URL || "").replace(/\/$/, "");
if (!baseUrl) {
  console.error("Usage: npm run smoke:production -- https://<your-domain>");
  process.exit(1);
}
const url = new URL(baseUrl);
const expectedHost = (process.env.SMOKE_EXPECTED_HOST || url.hostname).toLowerCase();
if (url.protocol !== "https:") {
  console.error("Production smoke refuses a non-HTTPS origin.");
  process.exit(1);
}
if (url.hostname.toLowerCase() !== expectedHost) {
  console.error(`Production smoke refuses host ${url.hostname}: expected ${expectedHost}.`);
  process.exit(1);
}

const failures = [];
function check(condition, message) {
  if (condition) console.log(`ok  ${message}`);
  else {
    console.error(`FAIL ${message}`);
    failures.push(message);
  }
}

async function request(path, init = {}) {
  return fetch(`${baseUrl}${path}`, { redirect: "manual", ...init });
}

// 1. Minimal health. The detailed operator health endpoint is protected; the
//    public one exposes only status and a build id.
const health = await request("/api/health/public");
const healthBody = await health.json().catch(() => ({}));
check(health.status === 200 && healthBody.status === "ok", `public health endpoint (${health.status})`);
check(typeof healthBody.buildId === "string" && healthBody.buildId.length > 0, "public health returns a build id");
check(
  Object.keys(healthBody).every((key) => ["status", "buildId"].includes(key)),
  "public health exposes no extra fields",
);

// 2. Canonical host and headers.
const home = await request("/");
check(home.status === 200 || home.status === 307, `landing page responds (${home.status})`);
const csp = home.headers.get("content-security-policy") ?? "";
const snapshot = JSON.parse(readFileSync(new URL("../security/headers.snapshot.json", import.meta.url), "utf8"));
for (const [name, expected] of Object.entries(snapshot)) {
  if (name === "content-security-policy") continue;
  check(home.headers.get(name) === expected, `${name} matches the security snapshot`);
}
check(csp.includes("frame-ancestors 'none'"), "CSP frame-ancestors none");
check(csp.includes("object-src 'none'"), "CSP object-src none");
check(!csp.includes("'unsafe-eval'"), "CSP has no unsafe-eval");
check(!/(^|[\s;])\*/.test(csp), "CSP has no wildcard sources");
check(csp.includes("https://challenges.cloudflare.com"), "CSP allows Turnstile");
if (process.env.REALTIME_MODE === "ably" || csp.includes("realtime.ably.io")) {
  check(csp.includes("wss://realtime.ably.io") && csp.includes("https://rest.ably.io"), "CSP allows the exact Ably hosts");
}
if (process.env.SENTRY_INGEST_HOST) {
  check(csp.includes(`https://${process.env.SENTRY_INGEST_HOST}`), "CSP allows the exact Sentry ingest host");
}

// 3. The design gallery must never ship.
const design = await request("/design");
check(design.status === 404, `/design is 404 (${design.status})`);

// 4. PWA manifest and service worker.
const manifest = await request("/manifest.webmanifest");
const manifestBody = await manifest.json().catch(() => ({}));
check(manifest.status === 200 && Array.isArray(manifestBody.icons) && manifestBody.icons.length > 0, "manifest with icons");
check(manifestBody.name === "Konnekt — Your university, socially connected", "manifest production name");
check(manifestBody.start_url === `${baseUrl}/pulse` || manifestBody.start_url === "/pulse", "manifest start URL");
check(manifestBody.scope === `${baseUrl}/` || manifestBody.scope === "/", "manifest scope");
const sw = await request("/sw.js");
check(sw.status === 200, `service worker available (${sw.status})`);

// 5. Public preview privacy.
const previewPath = process.env.SMOKE_PUBLIC_POST_PATH || "/p/00000000-0000-4000-8000-000000000000";
const preview = await request(previewPath);
const previewHtml = await preview.text();
check(preview.status < 500, `public preview responds (${preview.status})`);
check(/noindex/i.test(previewHtml), "public preview is noindex");
check(!/<meta[^>]+property=["']og:/i.test(previewHtml), "public preview has no Open Graph metadata");
if (process.env.SMOKE_PRIVATE_MARKER) {
  check(!previewHtml.includes(process.env.SMOKE_PRIVATE_MARKER), "public preview does not leak the private marker");
}

// 6. Session cookie flags through a real login when credentials are supplied.
if (process.env.SMOKE_TEST_EMAIL && process.env.SMOKE_TEST_PASSWORD) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL: baseUrl });
    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Email or username").fill(process.env.SMOKE_TEST_EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(process.env.SMOKE_TEST_PASSWORD);
    const loginButton = page.getByRole("button", { name: "Log in" });
    let enabled = await loginButton.isEnabled();
    for (let attempt = 0; attempt < 20 && !enabled; attempt += 1) {
      await page.waitForTimeout(500);
      enabled = await loginButton.isEnabled();
    }
    if (enabled) {
      await loginButton.click();
      await page.waitForURL((next) => !next.pathname.startsWith("/login"), { timeout: 30_000 });
      const cookies = await context.cookies();
      const session = cookies.find((cookie) => cookie.name === "konnekt_session");
      check(Boolean(session), "login sets the session cookie");
      check(
        session?.httpOnly === true && session?.secure === true && session?.sameSite === "Lax",
        "session cookie is httpOnly, Secure, SameSite=Lax",
      );
    } else {
      check(false, "login button stayed disabled");
    }
  } finally {
    await browser.close();
  }
} else {
  console.log("skip real login: set SMOKE_TEST_EMAIL and SMOKE_TEST_PASSWORD to enable it.");
}

// 7. Email domain readiness, by DNS record presence only. Nothing is printed
//    beyond a boolean, and no DNS value is echoed.
if (process.env.SMOKE_EMAIL_DOMAIN) {
  const domain = process.env.SMOKE_EMAIL_DOMAIN;
  const selector = process.env.SMOKE_DKIM_SELECTOR || "resend";
  const txt = async (name) => {
    try {
      return (await resolveTxt(name)).map((chunks) => chunks.join(""));
    } catch {
      return [];
    }
  };
  const spf = await txt(domain);
  check(spf.some((record) => record.startsWith("v=spf1")), "sending domain publishes SPF");
  const dmarc = await txt(`_dmarc.${domain}`);
  check(dmarc.some((record) => record.startsWith("v=DMARC1")), "sending domain publishes DMARC");
  const dkim = await txt(`${selector}._domainkey.${domain}`);
  check(dkim.length > 0, `sending domain publishes the ${selector} DKIM record`);
} else {
  console.log("skip email DNS readiness: set SMOKE_EMAIL_DOMAIN to enable it.");
}

if (failures.length) {
  console.error(`Production smoke failed with ${failures.length} issue(s).`);
  process.exit(1);
}
console.log("Production smoke passed.");
