import "server-only";
import { after } from "next/server";
import { dispatchSoon } from "./dispatch";

/**
 * Opportunistic delivery for small recipient sets. `after()` runs once the
 * response is sent; outside a request (tests, scripts) it throws and the row
 * stays PENDING for the scheduled dispatcher.
 */
export function scheduleOutboxDelivery(universityId: string, outboxId: string): void {
  try {
    after(async () => {
      await dispatchSoon(universityId, [outboxId]);
    });
  } catch {
    // Not in a request scope: the five-minute dispatcher will pick it up.
  }
}
