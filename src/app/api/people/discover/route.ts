import type { NextRequest } from "next/server";
import { apiError, noStore, socialApi } from "@/lib/api/social";
import { DISCOVERY_CHIPS, type DiscoveryChip } from "@/lib/domain/follow";
import { discoverPeople } from "@/lib/services/follow";

export async function GET(request: NextRequest) {
  const context = await socialApi(request);
  if ("response" in context) return context.response;
  try {
    const chip = new URL(request.url).searchParams.get("chip") ?? "department";
    const valid = DISCOVERY_CHIPS.includes(chip as DiscoveryChip) ? (chip as DiscoveryChip) : "department";
    const people = await discoverPeople(context.viewer, valid);
    return noStore({ people });
  } catch (error) {
    return apiError(error);
  }
}
