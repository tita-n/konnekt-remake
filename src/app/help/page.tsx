import type { Metadata } from "next";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { SupportForm } from "@/components/support/support-form";
import { Card } from "@/components/ui/display";
import { buttonStyles } from "@/components/ui/button-styles";

export const metadata: Metadata = { title: "Help" };

const FAQ = [
  {
    q: "How do I get verified?",
    a: "Sign up with your student email or matric number. If your university reviews IDs, a person on your campus checks it, usually within a few days. You can check the status on your verification page.",
  },
  {
    q: "Somebody is harassing me. What do I do?",
    a: "Use Report on the post, comment or message. Reporting is private and the other person is not told. If you are in danger, contact campus security or local emergency services first.",
  },
  {
    q: "Can I delete my account?",
    a: "Yes. Account settings has Delete account. It removes your profile and content and does not need anyone's permission. You can also export your data first.",
  },
  {
    q: "Why can't I post?",
    a: "Your campus or the platform may have paused a feature, or the site may be in read-only mode for maintenance. Signing in, exporting your data, deleting your account and contacting support always work.",
  },
  {
    q: "Do you read my messages?",
    a: "No. Messages are private between the people in the conversation. A report includes only what you choose to send.",
  },
];

export default async function HelpPage() {
  const session = await getSession();
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="text-small font-semibold text-accent-ink">Konnekt help</p>
      <h1 className="mt-1 text-h1 text-fg">A person reads every message</h1>
      <p className="mt-2 text-small text-fg-muted">
        Check the answers below first. If they do not help, send us the details and we will reply by email.
      </p>

      <div className="mt-6 space-y-3">
        {FAQ.map((item) => (
          <details key={item.q} className="rounded-card border border-border bg-surface p-4">
            <summary className="cursor-pointer text-small font-bold text-fg">{item.q}</summary>
            <p className="mt-2 text-small text-fg-muted">{item.a}</p>
          </details>
        ))}
      </div>

      <Card className="mt-8 p-5">
        <h2 className="text-h2 text-fg">Contact support</h2>
        <p className="mb-4 mt-1 text-small text-fg-muted">
          This goes to the people who run Konnekt, not to a bot. For urgent safety issues, contact your campus
          authority or local emergency number as well.
        </p>
        <SupportForm email={session?.user.email} />
      </Card>

      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/safety" className={buttonStyles({ variant: "secondary" })}>
          Safety centre
        </Link>
        <Link href="/legal/privacy" className={buttonStyles({ variant: "ghost" })}>
          Privacy
        </Link>
        <Link href="/" className={buttonStyles({ variant: "ghost" })}>
          Back to Konnekt
        </Link>
      </div>
    </main>
  );
}
