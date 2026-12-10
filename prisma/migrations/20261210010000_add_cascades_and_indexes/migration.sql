-- DropForeignKey
ALTER TABLE "BatchTransfer" DROP CONSTRAINT "BatchTransfer_fromBatchId_fkey";

-- DropForeignKey
ALTER TABLE "BatchTransfer" DROP CONSTRAINT "BatchTransfer_toBatchId_fkey";

-- CreateIndex
CREATE INDEX "Pond_siteId_idx" ON "Pond"("siteId");

-- CreateIndex
CREATE INDEX "DailyLog_batchId_idx" ON "DailyLog"("batchId");

-- CreateIndex
CREATE INDEX "GrowthCheck_batchId_idx" ON "GrowthCheck"("batchId");

-- CreateIndex
CREATE INDEX "HarvestEvent_batchId_idx" ON "HarvestEvent"("batchId");

-- CreateIndex
CREATE INDEX "Buyer_farmId_idx" ON "Buyer"("farmId");

-- CreateIndex
CREATE INDEX "Sale_status_idx" ON "Sale"("status");

-- CreateIndex
CREATE INDEX "Sale_batchId_idx" ON "Sale"("batchId");

-- CreateIndex
CREATE INDEX "FeedProduct_farmId_idx" ON "FeedProduct"("farmId");

-- CreateIndex
CREATE INDEX "Vendor_farmId_idx" ON "Vendor"("farmId");

-- CreateIndex
CREATE INDEX "InputReceipt_siteId_idx" ON "InputReceipt"("siteId");

-- CreateIndex
CREATE INDEX "Task_siteId_idx" ON "Task"("siteId");

-- CreateIndex
CREATE INDEX "Task_status_idx" ON "Task"("status");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_status_idx" ON "WhatsAppMessage"("status");

-- AddForeignKey
ALTER TABLE "BatchTransfer" ADD CONSTRAINT "BatchTransfer_fromBatchId_fkey" FOREIGN KEY ("fromBatchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchTransfer" ADD CONSTRAINT "BatchTransfer_toBatchId_fkey" FOREIGN KEY ("toBatchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

