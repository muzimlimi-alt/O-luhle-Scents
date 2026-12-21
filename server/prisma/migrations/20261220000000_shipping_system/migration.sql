-- Migration: shipping_system
-- Extends ShippingMethod with service-level, carrier, pricing-model, timing,
-- and province-coverage fields. Adds CollectionPoint, extends ShippingZone
-- with province surcharge, links Order to ShippingMethod, and adds parcel
-- dimensions to ProductVariant. All new columns are nullable or have
-- defaults so existing rows are unaffected.

-- CollectionPoint (new table)
CREATE TABLE "collection_points" (
  "id"            UUID         NOT NULL DEFAULT gen_random_uuid(),
  "name"          VARCHAR(100) NOT NULL,
  "address_line1" VARCHAR(255) NOT NULL,
  "address_line2" VARCHAR(255),
  "city"          VARCHAR(100) NOT NULL,
  "province"      VARCHAR(5)   NOT NULL,
  "postal_code"   VARCHAR(10)  NOT NULL,
  "phone"         VARCHAR(50),
  "opening_hours" VARCHAR(500),
  "instructions"  VARCHAR(1000),
  "active"        BOOLEAN      NOT NULL DEFAULT true,
  "created_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "collection_points_pkey" PRIMARY KEY ("id")
);

-- ShippingMethod extensions
ALTER TABLE "shipping_methods"
  ADD COLUMN IF NOT EXISTS "description"           VARCHAR(500),
  ADD COLUMN IF NOT EXISTS "service_level"         VARCHAR(30)   NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN IF NOT EXISTS "carrier"               VARCHAR(50)   NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN IF NOT EXISTS "pricing_model"         VARCHAR(30)   NOT NULL DEFAULT 'FLAT',
  ADD COLUMN IF NOT EXISTS "flat_rate"             DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "free_above"            DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "weight_rates"          JSONB,
  ADD COLUMN IF NOT EXISTS "min_days"              INTEGER,
  ADD COLUMN IF NOT EXISTS "max_days"              INTEGER,
  ADD COLUMN IF NOT EXISTS "cutoff_time"           VARCHAR(10),
  ADD COLUMN IF NOT EXISTS "provinces"             JSONB,
  ADD COLUMN IF NOT EXISTS "sort_order"            INTEGER       NOT NULL DEFAULT 0;

-- ShippingZone extensions
ALTER TABLE "shipping_zones"
  ADD COLUMN IF NOT EXISTS "provinces"  JSONB,
  ADD COLUMN IF NOT EXISTS "surcharge"  DECIMAL(10,2) NOT NULL DEFAULT 0;

-- Order extensions
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "shipping_method_id" UUID,
  ADD COLUMN IF NOT EXISTS "shipping_snapshot"  JSONB;

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_shipping_method_id_fkey"
  FOREIGN KEY ("shipping_method_id") REFERENCES "shipping_methods"("id")
  ON DELETE SET NULL ON UPDATE CASCADE
  DEFERRABLE INITIALLY DEFERRED;

-- ProductVariant parcel dimensions (mm) for DIM weight calculation
ALTER TABLE "product_variants"
  ADD COLUMN IF NOT EXISTS "length_mm" INTEGER,
  ADD COLUMN IF NOT EXISTS "width_mm"  INTEGER,
  ADD COLUMN IF NOT EXISTS "height_mm" INTEGER;
