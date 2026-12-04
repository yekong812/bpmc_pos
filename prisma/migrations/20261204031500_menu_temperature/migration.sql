ALTER TABLE "Menu" ADD COLUMN "temperatureEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrderItem" ADD COLUMN "temperature" TEXT;
