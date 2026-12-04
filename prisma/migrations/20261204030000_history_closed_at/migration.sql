ALTER TABLE "Order" ADD COLUMN "closedAt" DATETIME;

UPDATE "Order"
SET "closedAt" = CASE
  WHEN "status" = 'COMPLETED' THEN "completedAt"
  WHEN "status" = 'CANCELLED' THEN "cancelledAt"
END
WHERE "status" IN ('COMPLETED', 'CANCELLED');

CREATE INDEX "Order_closedAt_id_idx" ON "Order"("closedAt", "id");
