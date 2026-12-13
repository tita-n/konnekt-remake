import type { Metadata } from "next";
import Link from "next/link";
import { buttonStyles } from "@/components/ui/button-styles";

export const metadata: Metadata = { title: "Safety centre" };

const BLOCKS = [
  {
    title: "If you are in immediate danger",
    body: "Contact your campus security or local emergency services first. Konnekt support is not an emergency service and cannot send help.",
  },
  {
    title: "Report inside Konnekt",
    body: "Every post, comment and message has Report. Reports are private: the other person is not told. Moderators can remove content, warn, suspend or ban an account.",
  },
  {
    title: "Block and mute",
    body: "Blocking stops someone from messaging you or seeing your profile. They are not told. Muting hides their posts from your feed without telling them.",
  },
  {
    title: "Screenshots and evidence",
    body: "Keep your own copy of anything threatening. Do not delete a conversation you may need to show campus security. Our data export includes your messages.",
  },
  {
    title: "Your data",
    body: "You can export your data at any time. You can delete your account without asking anyone; some records are kept only where the law requires it.",
  },
];

export default function SafetyPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="text-small font-semibold text-accent-ink">Safety centre</p>
      <h1 className="mt-1 text-h1 text-fg">Get help, report harm, stay in control</h1>
      <div className="mt-6 space-y-3">
        {BLOCKS.map((block) => (
          <section key={block.title} className="rounded-card border border-border bg-surface p-4">
            <h2 className="text-h3 text-fg">{block.title}</h2>
            <p className="mt-1 text-small text-fg-muted">{block.body}</p>
          </section>
        ))}
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/help" className={buttonStyles({ variant: "primary" })}>
          Contact a person
        </Link>
        <Link href="/legal/privacy" className={buttonStyles({ variant: "secondary" })}>
          Privacy notice
        </Link>
      </div>
    </main>
  );
}
