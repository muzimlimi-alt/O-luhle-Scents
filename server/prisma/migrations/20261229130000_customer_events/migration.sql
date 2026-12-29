-- Minimal, PII-free conversion-funnel analytics for the registration flow.
CREATE TABLE IF NOT EXISTS "customer_events" (
  "id" UUID NOT NULL,
  "type" VARCHAR(60) NOT NULL,
  "meta" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "customer_events_type_created_at_idx" ON "customer_events"("type", "created_at");
