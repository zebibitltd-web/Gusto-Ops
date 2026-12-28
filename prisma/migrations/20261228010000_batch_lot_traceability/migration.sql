-- Lot traceability: where a batch's fish came from and how old they are. All columns are optional, so existing batches are unchanged.
ALTER TABLE "Batch" ADD COLUMN "lotId" TEXT;
ALTER TABLE "Batch" ADD COLUMN "hatchDate" TIMESTAMP(3);
ALTER TABLE "Batch" ADD COLUMN "supplierName" TEXT;
ALTER TABLE "Batch" ADD COLUMN "purchasePricePerFish" DOUBLE PRECISION;
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_purchase_price_check" CHECK ("purchasePricePerFish" IS NULL OR "purchasePricePerFish" >= 0);
CREATE INDEX "Batch_lotId_idx" ON "Batch"("lotId");
