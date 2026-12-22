-- Gift set order lines record their contents at purchase time.
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "bundle_snapshot" JSONB;
