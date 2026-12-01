-- Aggregate-only real-user monitoring. No raw events, identifiers or URLs.
CREATE TABLE "PerformanceAggregate" (
    "id" TEXT NOT NULL,
    "routeTemplate" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "hour" TIMESTAMP(3) NOT NULL,
    "connectionClass" TEXT NOT NULL,
    "region" TEXT NOT NULL DEFAULT 'unknown',
    "buckets" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PerformanceAggregate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PerformanceAggregate_routeTemplate_metric_hour_connec_key"
  ON "PerformanceAggregate"("routeTemplate", "metric", "hour", "connectionClass", "region");
CREATE INDEX "PerformanceAggregate_hour_idx" ON "PerformanceAggregate"("hour");
CREATE INDEX "PerformanceAggregate_routeTemplate_metric_hour_idx"
  ON "PerformanceAggregate"("routeTemplate", "metric", "hour");
