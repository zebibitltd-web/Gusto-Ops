-- Release 2+3: receipt voiding (audit-safe) and stock write-off layers. Additive/relaxing only.
ALTER TABLE "InputReceipt" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "InputReceipt" ADD COLUMN "voidReason" TEXT;
ALTER TABLE "InputReceipt" ADD COLUMN "voidedById" TEXT;

ALTER TABLE "FeedConsumption" ALTER COLUMN "dailyLogId" DROP NOT NULL;
ALTER TABLE "FeedConsumption" ALTER COLUMN "batchId" DROP NOT NULL;
