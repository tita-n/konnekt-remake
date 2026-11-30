-- migration-safety: destructive-approved: replacing the guard triggers by name is idempotent and does not delete data
-- The last active platform admin cannot be removed, demoted or suspended.
-- An advisory transaction lock serializes concurrent attempts so two admins
-- cannot each observe "one other admin remains" and both proceed.
CREATE OR REPLACE FUNCTION protect_last_platform_admin() RETURNS trigger AS $$
DECLARE
  remaining integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('konnekt:last-platform-admin'));

  IF TG_TABLE_NAME = 'RoleAssignment' THEN
    IF OLD.role = 'PLATFORM_ADMIN' AND (TG_OP = 'DELETE' OR NEW.role <> 'PLATFORM_ADMIN') THEN
      SELECT count(*) INTO remaining
      FROM "RoleAssignment" ra
      JOIN "User" u ON u.id = ra."userId"
      WHERE ra.role = 'PLATFORM_ADMIN'
        AND ra.id <> OLD.id
        AND u.status IN ('VERIFIED', 'ALUMNI');
      IF remaining = 0 THEN
        RAISE EXCEPTION 'The last active platform admin cannot be removed or demoted';
      END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_TABLE_NAME = 'User' AND NEW.status = 'SUSPENDED' AND OLD.status <> 'SUSPENDED' THEN
    IF EXISTS (SELECT 1 FROM "RoleAssignment" WHERE "userId" = NEW.id AND role = 'PLATFORM_ADMIN') THEN
      SELECT count(*) INTO remaining
      FROM "RoleAssignment" ra
      JOIN "User" u ON u.id = ra."userId"
      WHERE ra.role = 'PLATFORM_ADMIN'
        AND ra."userId" <> NEW.id
        AND u.status IN ('VERIFIED', 'ALUMNI');
      IF remaining = 0 THEN
        RAISE EXCEPTION 'The last active platform admin cannot be suspended';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS protect_last_platform_admin_role ON "RoleAssignment";
CREATE TRIGGER protect_last_platform_admin_role
  BEFORE DELETE OR UPDATE OF role ON "RoleAssignment"
  FOR EACH ROW EXECUTE FUNCTION protect_last_platform_admin();

DROP TRIGGER IF EXISTS protect_last_platform_admin_user ON "User";
CREATE TRIGGER protect_last_platform_admin_user
  BEFORE UPDATE OF status ON "User"
  FOR EACH ROW EXECUTE FUNCTION protect_last_platform_admin();
