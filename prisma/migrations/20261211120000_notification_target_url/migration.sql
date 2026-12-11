-- Expand: notifications may carry the exact deep link (for example a comment
-- anchor) instead of only a type/id pair.
ALTER TABLE "Notification" ADD COLUMN "targetUrl" TEXT;
