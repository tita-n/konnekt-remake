-- Expand-only: a defaulted column and a new singleton table. No destructive DDL.
ALTER TABLE "University" ADD COLUMN "signupCap" INTEGER NOT NULL DEFAULT 500;

CREATE TABLE "PlatformControl" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "readOnly" BOOLEAN NOT NULL DEFAULT false,
    "features" JSONB NOT NULL DEFAULT '{}',
    "bannerMessage" TEXT,
    "bannerSeverity" TEXT NOT NULL DEFAULT 'INFO',
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformControl_pkey" PRIMARY KEY ("id")
);
