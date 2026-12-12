import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUniversityRole } from "@/lib/auth/guards";
import { getUniversitySettings } from "@/lib/services/admin";
import { getSignupCapacity } from "@/lib/services/brakes";
import { UniversitySettingsForm } from "@/components/admin/university-settings-form";
import { Card } from "@/components/ui/display";

export const metadata: Metadata = { title: "University settings" };

export default async function UniversitySettingsPage() {
  const user = await requireUniversityRole(["UNIVERSITY_ADMIN"]);
  const [settings, capacity] = await Promise.all([
    getUniversitySettings(user.universityId),
    getSignupCapacity(user.universityId),
  ]);
  if (!settings) notFound();

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-h1 text-fg">University settings</h1>
        <p className="mt-1 max-w-2xl text-small text-fg-muted">
          The accent becomes the brand colour for every student here. It must pass contrast in both themes before it
          can be saved.
        </p>
      </header>
      <Card className="p-4">
        <h2 className="text-h3 text-fg">Signup capacity</h2>
        <p className="mt-1 text-small text-fg-muted">
          {capacity.verifiedOrPending} of {capacity.cap} verified and pending students.
          {capacity.reached
            ? " New sign-ups now go to the waitlist. Existing students are unaffected."
            : " New sign-ups continue until the cap is reached."}
        </p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${capacity.verifiedOrPending} of ${capacity.cap} places used`}>
          <div
            className="h-full rounded-full bg-accent"
            style={{ width: `${Math.min(100, Math.round((capacity.verifiedOrPending / capacity.cap) * 100))}%` }}
          />
        </div>
        <p className="mt-2 text-[0.75rem] text-fg-subtle">Only a platform admin can change the cap.</p>
      </Card>
      <UniversitySettingsForm settings={settings} />
    </div>
  );
}
