-- Phase 8 F8.1 — Real-user Core Web Vitals samples.
-- PII-free by schema: only metric/value/path/device/createdAt.
-- Retention 30 days, swept by runRetentionSweep (retentionService.js).
CREATE TABLE IF NOT EXISTS "perf_rum_samples" (
    "id"          UUID          NOT NULL,
    "metric"      VARCHAR(8)    NOT NULL,
    "value"       DOUBLE PRECISION NOT NULL,
    "path"        VARCHAR(200)  NOT NULL,
    "device_type" VARCHAR(10)   NOT NULL,
    "created_at"  TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "perf_rum_samples_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "perf_rum_samples_metric_created_at_idx"
  ON "perf_rum_samples" ("metric", "created_at");

CREATE INDEX IF NOT EXISTS "perf_rum_samples_path_metric_idx"
  ON "perf_rum_samples" ("path", "metric");
