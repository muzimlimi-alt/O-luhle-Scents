-- AlterTable
ALTER TABLE "shipping_methods" ADD COLUMN "scope" VARCHAR(20) NOT NULL DEFAULT 'DOMESTIC',
ADD COLUMN "allows_po_box" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "max_weight_grams" INTEGER,
ADD COLUMN "max_length_mm" INTEGER,
ADD COLUMN "max_width_mm" INTEGER,
ADD COLUMN "max_height_mm" INTEGER;
