UPDATE "Order"
SET "status" = 'PREPARING', "version" = "version" + 1
WHERE "status" = 'QUEUED' AND "paymentStatus" IN ('MANUALLY_CONFIRMED', 'FREE');
