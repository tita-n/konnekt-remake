import { AlertTriangle, Info, ShieldAlert } from "lucide-react";
import { getBanner } from "@/lib/services/brakes";
import { cn } from "@/lib/utils";

const TONE = {
  INFO: "border-accent/30 bg-accent-soft text-accent-soft-fg",
  WARNING: "border-warning/40 bg-warning-soft text-warning",
  CRITICAL: "border-danger/40 bg-danger-soft text-danger",
} as const;

const ICON = { INFO: Info, WARNING: AlertTriangle, CRITICAL: ShieldAlert } as const;

/** Site-wide notice set by a platform admin. Never renders user content. */
export async function SiteNotice() {
  const banner = await getBanner().catch(() => null);
  if (!banner) return null;
  const Icon = ICON[banner.severity];
  return (
    <div role="status" className={cn("border-b px-4 py-2.5", TONE[banner.severity])}>
      <div className="mx-auto flex max-w-6xl items-start gap-2 text-small font-semibold">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <p>{banner.message}</p>
      </div>
    </div>
  );
}
