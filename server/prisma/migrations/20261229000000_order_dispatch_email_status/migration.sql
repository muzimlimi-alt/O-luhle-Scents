-- Dispatch-notification tracking on orders.
-- Records whether the "order dispatched" customer email was sent at shipment
-- time, so admins can see the outcome and retry without rebooking the shipment.
ALTER TABLE "orders" ADD COLUMN "dispatch_email_status" VARCHAR(20);
ALTER TABLE "orders" ADD COLUMN "dispatch_email_at" TIMESTAMP(3);
ALTER TABLE "orders" ADD COLUMN "dispatch_email_error" TEXT;
