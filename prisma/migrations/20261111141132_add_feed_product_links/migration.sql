-- AlterTable
ALTER TABLE "FeedProduct" ADD COLUMN     "pelletSizeMm" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "InputReceipt" ADD COLUMN     "feedProductId" TEXT;

-- AddForeignKey
ALTER TABLE "InputReceipt" ADD CONSTRAINT "InputReceipt_feedProductId_fkey" FOREIGN KEY ("feedProductId") REFERENCES "FeedProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;
