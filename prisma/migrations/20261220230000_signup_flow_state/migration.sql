-- Explicit signup flow state. Additive: existing drafts start at METHOD and
-- are recognised from their proof fields by the step guard.
CREATE TYPE "SignupStep" AS ENUM ('METHOD', 'STUDENT_EMAIL', 'ID_CARD', 'VOUCH', 'ACCOUNT', 'VERIFY_EMAIL');

ALTER TABLE "SignupDraft" ADD COLUMN "requestId" TEXT;
ALTER TABLE "SignupDraft" ADD COLUMN "step" "SignupStep" NOT NULL DEFAULT 'METHOD';

CREATE UNIQUE INDEX "SignupDraft_requestId_key" ON "SignupDraft"("requestId");
