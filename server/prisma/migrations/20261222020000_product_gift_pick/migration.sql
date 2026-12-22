-- "Gifted by TOCA": products hand-picked as gifts (gift sets are included
-- automatically), with their own display order.
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "is_gift_pick" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "gift_order" INTEGER NOT NULL DEFAULT 0;
