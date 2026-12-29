-- Add structured-sections columns to legal_policies and legal_policy_versions.
-- Both columns are nullable with sensible defaults so no backfill is required —
-- policies that have only raw `content` keep working, and the admin-dashboard
-- lazily converts them to sectionsJson on first edit.

ALTER TABLE "legal_policies"
  ADD COLUMN IF NOT EXISTS "sections_json" TEXT,
  ADD COLUMN IF NOT EXISTS "schema_version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "legal_policy_versions"
  ADD COLUMN IF NOT EXISTS "sections_json" TEXT,
  ADD COLUMN IF NOT EXISTS "schema_version" INTEGER NOT NULL DEFAULT 1;
