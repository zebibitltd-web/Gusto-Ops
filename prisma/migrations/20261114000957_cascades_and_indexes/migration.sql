-- DropForeignKey
ALTER TABLE "BatchCloseOut" DROP CONSTRAINT "BatchCloseOut_batchId_fkey";

-- DropForeignKey
ALTER TABLE "BatchTransfer" DROP CONSTRAINT "BatchTransfer_fromBatchId_fkey";

-- DropForeignKey
ALTER TABLE "BatchTransfer" DROP CONSTRAINT "BatchTransfer_toBatchId_fkey";

-- DropForeignKey
ALTER TABLE "DailyLog" DROP CONSTRAINT "DailyLog_batchId_fkey";

-- DropForeignKey
ALTER TABLE "GrowthCheck" DROP CONSTRAINT "GrowthCheck_batchId_fkey";

-- CreateIndex
CREATE INDEX "Payment_saleId_idx" ON "Payment"("saleId");

-- CreateIndex
CREATE INDEX "Sale_status_dueDate_idx" ON "Sale"("status", "dueDate");

-- CreateIndex
CREATE INDEX "Sale_buyerId_idx" ON "Sale"("buyerId");

-- AddForeignKey
ALTER TABLE "BatchTransfer" ADD CONSTRAINT "BatchTransfer_fromBatchId_fkey" FOREIGN KEY ("fromBatchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchTransfer" ADD CONSTRAINT "BatchTransfer_toBatchId_fkey" FOREIGN KEY ("toBatchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyLog" ADD CONSTRAINT "DailyLog_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GrowthCheck" ADD CONSTRAINT "GrowthCheck_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchCloseOut" ADD CONSTRAINT "BatchCloseOut_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
