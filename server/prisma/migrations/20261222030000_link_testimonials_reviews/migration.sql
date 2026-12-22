-- Link testimonials and product reviews: a testimonial can come from a
-- signed-in customer, and reviews can be submitted together with one.
ALTER TABLE "testimonials" ADD COLUMN IF NOT EXISTS "customer_id" UUID;
ALTER TABLE "product_reviews" ADD COLUMN IF NOT EXISTS "testimonial_id" UUID;

CREATE INDEX IF NOT EXISTS "testimonials_customer_id_idx" ON "testimonials"("customer_id");
CREATE INDEX IF NOT EXISTS "product_reviews_testimonial_id_idx" ON "product_reviews"("testimonial_id");

ALTER TABLE "testimonials" ADD CONSTRAINT "testimonials_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "product_reviews" ADD CONSTRAINT "product_reviews_testimonial_id_fkey" FOREIGN KEY ("testimonial_id") REFERENCES "testimonials"("id") ON DELETE SET NULL ON UPDATE CASCADE;
