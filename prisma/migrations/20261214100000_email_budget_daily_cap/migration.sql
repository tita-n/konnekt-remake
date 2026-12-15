-- Daily per-campus signup waves, on top of the total signup cap.
ALTER TABLE "University" ADD COLUMN "dailySignupCap" INTEGER NOT NULL DEFAULT 40;

-- Account-wide email counters for the provider's free plan. Scopes are "day"
-- and "month"; the key is the UTC window (2026-12-14 / 2026-12).
CREATE TABLE "EmailSendCounter" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "windowKey" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailSendCounter_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailSendCounter_scope_windowKey_key" ON "EmailSendCounter"("scope", "windowKey");
