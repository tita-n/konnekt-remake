-- Additive: per-university new-account wait and staff exemption for creating communities/events.
ALTER TABLE "University"
  ADD COLUMN "newAccountWaitHours" INTEGER NOT NULL DEFAULT 24,
  ADD COLUMN "exemptStaff" BOOLEAN NOT NULL DEFAULT true;
