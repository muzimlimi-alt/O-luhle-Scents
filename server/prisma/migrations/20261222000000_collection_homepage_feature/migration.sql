-- Collections can be featured on the storefront homepage with a short tagline.
-- IF NOT EXISTS: the columns were first added to the dev database directly.
ALTER TABLE "collections" ADD COLUMN IF NOT EXISTS "featured_on_homepage" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "collections" ADD COLUMN IF NOT EXISTS "homepage_tagline" VARCHAR(200);
