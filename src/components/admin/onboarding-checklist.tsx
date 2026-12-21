import Link from "next/link";
import { CheckCircle2, Circle } from "lucide-react";
import { Card } from "@/components/ui/display";

/** A short, honest launch checklist for a campus admin. Counts only. */
export function OnboardingChecklist({
  universityId,
  staffCount,
  policyVersion,
  accentColor,
  announcements,
  posts,
}: {
  universityId: string;
  staffCount: number;
  policyVersion: string;
  accentColor: string;
  announcements: number;
  posts: number;
}) {
  const items = [
    {
      done: policyVersion.trim().length > 0 && /^#[0-9a-f]{6}$/i.test(accentColor),
      label: "Set your policy version and accent colour",
      href: "/admin/settings",
      hint: "The accent must pass contrast; the policy version is what students accept.",
    },
    {
      done: staffCount >= 2,
      label: "Invite a second admin or reviewer",
      href: "/admin/team",
      hint: "One person alone cannot review a queue or cover a holiday.",
    },
    {
      done: announcements > 0,
      label: "Publish a welcome announcement",
      href: "/admin/announcements",
      hint: "Tell students what the space is for and how to get help.",
    },
    {
      done: posts > 0,
      label: "Seed content before launch",
      href: "/admin/communities",
      hint: "An empty campus looks broken. Create a community, add one event and post a welcome thread.",
    },
    {
      done: true,
      label: "Read the moderator and reviewer guides",
      href: "/admin/guide",
      hint: "Two short pages: evidence, decisions and what never to ask for.",
    },
  ];

  return (
    <Card className="p-4">
      <h2 className="text-h3 text-fg">Launch checklist</h2>
      <ul className="mt-3 space-y-2.5">
        {items.map((item) => (
          <li key={item.label} className="flex items-start gap-2.5">
            {item.done ? (
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
            ) : (
              <Circle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
            )}
            <div>
              <Link href={item.href} className="text-small font-semibold text-fg hover:underline">
                {item.label}
              </Link>
              <p className="text-[0.75rem] text-fg-subtle">{item.hint}</p>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
