/*
  Warnings:

  - Made the column `pelletSizeMm` on table `FeedProduct` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "DailyLog" ADD COLUMN     "feedProductId" TEXT;

-- AlterTable
ALTER TABLE "FeedProduct" ADD COLUMN     "brand" TEXT NOT NULL DEFAULT 'Generic',
ALTER COLUMN "pelletSizeMm" SET NOT NULL,
ALTER COLUMN "pelletSizeMm" SET DEFAULT 0;

-- AddForeignKey
ALTER TABLE "DailyLog" ADD CONSTRAINT "DailyLog_feedProductId_fkey" FOREIGN KEY ("feedProductId") REFERENCES "FeedProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;
