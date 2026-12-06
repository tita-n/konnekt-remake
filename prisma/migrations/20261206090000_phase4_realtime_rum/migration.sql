-- Record the realtime transport each client used alongside existing RUM
-- dimensions. Existing rows default to "none"; no backfill is needed.
-- migration-safety: destructive-approved: replaces a unique index with a strict superset of the same columns; no row or column is removed and the swap runs in one transaction.
ALTER TABLE "PerformanceAggregate"
  ADD COLUMN IF NOT EXISTS "realtimeMode" TEXT NOT NULL DEFAULT 'none';

DROP INDEX IF EXISTS "PerformanceAggregate_routeTemplate_metric_hour_connectionClass_region_key";
CREATE UNIQUE INDEX IF NOT EXISTS "PerformanceAggregate_routeTemplate_metric_hour_connectionClass_region_realtimeMode_key"
  ON "PerformanceAggregate"("routeTemplate", "metric", "hour", "connectionClass", "region", "realtimeMode");
