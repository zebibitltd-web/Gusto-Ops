-- AlterEnum
ALTER TYPE "AlertType" ADD VALUE 'LOW_STOCK';

-- AlterTable
ALTER TABLE "FeedProduct" ADD COLUMN     "lowStockThresholdKg" DOUBLE PRECISION DEFAULT 100;

