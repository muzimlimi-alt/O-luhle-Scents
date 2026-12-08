-- Verified email-change fields on customers. Nullable so existing rows are
-- untouched; the token column is unique (matching the password_reset_token
-- pattern) so the confirmation lookup is an indexed hash hit. TIMESTAMPTZ
-- (not plain TIMESTAMP) so the expiry comparison stays honest across
-- timezones — same correction we applied to password_changed_at.
--
-- Reversible via:
--   ALTER TABLE "customers" DROP COLUMN "email_change_token_expires_at";
--   ALTER TABLE "customers" DROP COLUMN "email_change_token";
--   ALTER TABLE "customers" DROP COLUMN "pending_email";
ALTER TABLE "customers"
  ADD COLUMN "pending_email" VARCHAR(150),
  ADD COLUMN "email_change_token" VARCHAR(128),
  ADD COLUMN "email_change_token_expires_at" TIMESTAMPTZ;

CREATE UNIQUE INDEX "customers_email_change_token_key"
  ON "customers"("email_change_token");
