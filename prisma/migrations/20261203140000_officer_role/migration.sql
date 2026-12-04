-- OFFICER is scoped to one academic node. Same rank tier as MODERATOR; only a
-- university admin or platform admin may assign or remove it.
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'OFFICER';

ALTER TABLE "RoleAssignment" ADD COLUMN "scopeNodeId" TEXT;

ALTER TABLE "RoleAssignment"
  ADD CONSTRAINT "RoleAssignment_scopeNodeId_fkey"
  FOREIGN KEY ("scopeNodeId") REFERENCES "AcademicNode"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "RoleAssignment_universityId_role_scopeNodeId_idx"
  ON "RoleAssignment" ("universityId", "role", "scopeNodeId");
CREATE INDEX "RoleAssignment_scopeNodeId_idx" ON "RoleAssignment" ("scopeNodeId");
