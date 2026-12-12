import { PrismaClient } from "@prisma/client";
import { Resend } from "resend";
import {
  assertProductionBootstrapEnvironment,
  bootstrapProduction,
  parseUniversityConfig,
} from "./production-bootstrap-lib";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

async function main(): Promise<void> {
  assertProductionBootstrapEnvironment(process.env);
  const config = parseUniversityConfig(process.env.PRODUCTION_UNIVERSITY_JSON!);
  const resend = new Resend(process.env.RESEND_API_KEY!);
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });

  try {
    const result = await bootstrapProduction(db, {
      university: config,
      academicCsv: process.env.PRODUCTION_ACADEMIC_CSV!,
      universityAdminEmail: process.env.PRODUCTION_UNIVERSITY_ADMIN_EMAIL!,
      platformAdminEmail: process.env.PRODUCTION_PLATFORM_ADMIN_EMAIL!,
      appUrl: process.env.APP_URL!,
      sendInvite: async ({ to, role, universityName, resetUrl }) => {
        const roleLabel = role === "PLATFORM_ADMIN" ? "platform administrator" : "university administrator";
        const html = `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#0c1411">
          <h1 style="font-size:22px">Set your Konnekt ${roleLabel} password</h1>
          <p style="font-size:15px;line-height:1.6">You have been invited to administer ${escapeHtml(universityName)} on Konnekt. Use the single-use link below to choose a password. It expires in 30 minutes.</p>
          <p><a href="${escapeHtml(resetUrl)}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#147A57;color:#fff;text-decoration:none">Choose a password</a></p>
          <p style="font-size:13px;color:#5c6b64">If you were not expecting this, ignore the email. Konnekt staff will never ask you for a password or an ID photo by email.</p>
        </body></html>`;
        const { error } = await resend.emails.send({
          from: process.env.EMAIL_FROM!,
          to,
          subject: `Set your Konnekt ${roleLabel} password`,
          html,
          text: `Set your Konnekt ${roleLabel} password (expires in 30 minutes): ${resetUrl}`,
        });
        if (error) throw new Error(`Password-set email was not accepted (${error.name}).`);
      },
    });

    // Counts only. No email address, password or token is printed.
    console.log(
      `Production bootstrap complete: university ${result.universityCreated ? "created" : "reused"}, ` +
        `${result.academicNodesCreated} academic nodes created, ` +
        `university admin ${result.universityAdminCreated ? "created" : "reused"}, ` +
        `platform admin ${result.platformAdminCreated ? "created" : "reused"}, ` +
        `${result.invitesSent} invite email(s) sent.`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(`Production bootstrap failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
});
