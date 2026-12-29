-- Create legal_policies and legal_policy_versions tables.
-- These were present in the schema but never had a CREATE TABLE migration,
-- which caused migrate deploy to fail on Neon/fresh databases.

CREATE TYPE "LegalPolicyStatus" AS ENUM (
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'PUBLISHED',
  'ARCHIVED'
);

CREATE TABLE "legal_policies" (
  "id"               UUID        NOT NULL DEFAULT gen_random_uuid(),
  "title"            VARCHAR(200) NOT NULL,
  "slug"             VARCHAR(100) NOT NULL,
  "content"          TEXT        NOT NULL,
  "sections_json"    TEXT,
  "schema_version"   INTEGER     NOT NULL DEFAULT 1,
  "summary"          VARCHAR(500),
  "status"           "LegalPolicyStatus" NOT NULL DEFAULT 'DRAFT',
  "version"          INTEGER     NOT NULL DEFAULT 1,
  "effective_date"   TIMESTAMP(3),
  "published_at"     TIMESTAMP(3),
  "meta_title"       VARCHAR(70),
  "meta_description" VARCHAR(180),
  "created_by_id"    UUID,
  "updated_by_id"    UUID,
  "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "legal_policies_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "legal_policies_slug_key" ON "legal_policies"("slug");

CREATE TABLE "legal_policy_versions" (
  "id"             UUID         NOT NULL DEFAULT gen_random_uuid(),
  "policy_id"      UUID         NOT NULL,
  "version"        INTEGER      NOT NULL,
  "title"          VARCHAR(200) NOT NULL,
  "content"        TEXT         NOT NULL,
  "sections_json"  TEXT,
  "schema_version" INTEGER      NOT NULL DEFAULT 1,
  "status"         VARCHAR(30)  NOT NULL,
  "change_notes"   TEXT,
  "created_by_id"  UUID,
  "created_at"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "legal_policy_versions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "legal_policy_versions_policy_id_version_idx"
  ON "legal_policy_versions"("policy_id", "version");

ALTER TABLE "legal_policy_versions"
  ADD CONSTRAINT "legal_policy_versions_policy_id_fkey"
  FOREIGN KEY ("policy_id") REFERENCES "legal_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
