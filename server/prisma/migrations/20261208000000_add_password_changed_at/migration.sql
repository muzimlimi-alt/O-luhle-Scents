-- Add password_changed_at timestamp used to invalidate customer JWTs after a
-- password rotation. Nullable with no default: existing rows stay NULL, which
-- the middleware treats as "no session-invalidation floor", so already-issued
-- tokens keep working until the owner next changes their password. Reversible
-- via `ALTER TABLE "customers" DROP COLUMN "password_changed_at";`.
--
-- TIMESTAMPTZ (not plain TIMESTAMP) because the auth middleware compares it to
-- the JWT `iat` claim (seconds since epoch, UTC). TIMESTAMP without timezone
-- stores the server's local wall clock without the +0200/+0000 metadata, so
-- Prisma deserialises it as if it were UTC — producing a 2-hour drift on a
-- SAST server that makes every brand-new token look older than its own
-- password-set moment, which would reject every session.
ALTER TABLE "customers"
  ADD COLUMN "password_changed_at" TIMESTAMPTZ;
