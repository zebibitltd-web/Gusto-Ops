-- AlterEnum
ALTER TYPE "AlertType" ADD VALUE 'LOW_STOCK';

-- AlterTable
ALTER TABLE "FeedProduct" ADD COLUMN     "lowStockThresholdKg" DOUBLE PRECISION DEFAULT 100;

-- AlterTable
ALTER TABLE "Alert" ADD COLUMN     "farmId" TEXT;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

