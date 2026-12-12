import type { Metadata } from "next";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { getPlatformState } from "@/lib/services/brakes";
import { Card } from "@/components/ui/display";
import { PlatformControlsForm } from "@/components/platform/brakes-form";

export const metadata: Metadata = { title: "Brakes" };

export default async function PlatformControlsPage() {
  await requirePlatformAdmin();
  const state = await getPlatformState();

  return (
    <div className="space-y-5">
      <header>
        <p className="text-small font-semibold text-accent-ink">Pilot safety</p>
        <h1 className="mt-0.5 text-h1 text-fg">Brakes and notices</h1>
        <p className="mt-1 max-w-2xl text-small text-fg-muted">
          These take effect within seconds on every server, are enforced server-side, and every change requires an
          audited reason.
        </p>
      </header>
      <Card className="p-4">
        <PlatformControlsForm
          readOnly={state.readOnly}
          features={state.features}
          bannerMessage={state.bannerMessage}
          bannerSeverity={state.bannerSeverity}
        />
      </Card>
    </div>
  );
}
