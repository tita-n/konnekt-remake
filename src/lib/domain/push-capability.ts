import type { PushAvailability } from "@/lib/push/client";

/** Show the push setup/test section only when the deployment has push keys. */
export function pushSectionVisible(configured: boolean): boolean {
  return configured;
}

/** Enable/test controls only make sense when configured and a supported browser. */
export function pushControlsVisible(
  configured: boolean,
  state: PushAvailability["state"] | null | undefined,
): boolean {
  if (!configured) return false;
  return state !== "unsupported" && state !== "denied" && state !== "ios-needs-install";
}
