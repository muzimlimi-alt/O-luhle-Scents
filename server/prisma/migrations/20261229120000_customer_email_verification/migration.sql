-- Email verification for customer accounts.
-- Adds a verified-at timestamp and a hashed, expiring verification token.
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "email_verified_at" TIMESTAMPTZ(3);
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "email_verify_token" VARCHAR(128);
ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "email_verify_expires_at" TIMESTAMPTZ(3);

-- Unique index on the (hashed) token so a lookup can't match two accounts.
CREATE UNIQUE INDEX IF NOT EXISTS "customers_email_verify_token_key" ON "customers"("email_verify_token");

-- Grandfather every account that already has a password: it registered under
-- the old rules (no verification existed), so mark it verified using the best
-- timestamp we have. Without this, existing customers would lose access to
-- their own order history the moment this feature ships.
UPDATE "customers"
   SET "email_verified_at" = COALESCE("password_changed_at", "created_at", now())
 WHERE "password_hash" IS NOT NULL
   AND "email_verified_at" IS NULL;
