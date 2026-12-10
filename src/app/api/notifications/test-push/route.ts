import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
// Test-push verification must find the account before entering tenant scope.
// eslint-disable-next-line no-restricted-imports
import { platformDb } from "@/lib/db/platform";
import { tenantDb } from "@/lib/db/tenant";
import { sendTestPush } from "@/lib/push/subscriptions";
import { pushConfigured } from "@/lib/push/web-push";

function secretMatches(provided: string | null): boolean {
  const expected = process.env.NOTIFICATION_DISPATCH_SECRET;
  if (!expected) return false;
  if (!provided) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Staging-only, operator-only verification. It is disabled unless
 * PUSH_TEST_ALLOWED=1 (set only in the staging environment) and requires the
 * dispatcher secret. It sends no content: one type and one title.
 */
export async function POST(request: NextRequest) {
  if (process.env.PUSH_TEST_ALLOWED !== "1" || !pushConfigured()) {
    return Response.json({ error: "Not available." }, { status: 404 });
  }
  const header = request.headers.get("authorization");
  const bearer = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
  if (!secretMatches(bearer)) {
    return Response.json({ error: "Not authorised." }, { status: 401 });
  }
  let email = "";
  try {
    const body = (await request.json()) as { email?: unknown };
    email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  } catch {
    email = "";
  }
  if (!email) return Response.json({ error: "email is required." }, { status: 400 });
  const user = await platformDb.user.findUnique({
    where: { email },
    select: { id: true, universityId: true, roles: { select: { role: true } } },
  });
  if (!user || !user.roles.some((role) => role.role === "PLATFORM_ADMIN")) {
    return Response.json({ error: "Not available." }, { status: 404 });
  }
  const result = await sendTestPush(tenantDb(user.universityId), user.universityId, user.id);
  return Response.json({ sent: result.sent }, { headers: { "Cache-Control": "no-store" } });
}
