-- Stage B: FIFO consumption layers + reversible test-data flag. Additive only.

ALTER TABLE "Batch" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "PondRate" ADD COLUMN "isTest" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "FeedConsumption" (
    "id" TEXT NOT NULL,
    "dailyLogId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "receiptId" TEXT,
    "feedProductId" TEXT NOT NULL,
    "quantityKg" DOUBLE PRECISION NOT NULL,
    "unitCostPerKg" DOUBLE PRECISION NOT NULL,
    "isEstimate" BOOLEAN NOT NULL DEFAULT false,
    "kind" TEXT NOT NULL DEFAULT 'CONSUMPTION',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FeedConsumption_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FeedConsumption_dailyLogId_idx" ON "FeedConsumption"("dailyLogId");
CREATE INDEX "FeedConsumption_batchId_idx" ON "FeedConsumption"("batchId");
CREATE INDEX "FeedConsumption_receiptId_idx" ON "FeedConsumption"("receiptId");

ALTER TABLE "FeedConsumption" ADD CONSTRAINT "FeedConsumption_dailyLogId_fkey"
  FOREIGN KEY ("dailyLogId") REFERENCES "DailyLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FeedConsumption" ADD CONSTRAINT "FeedConsumption_receiptId_fkey"
  FOREIGN KEY ("receiptId") REFERENCES "InputReceipt"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill one LEGACY layer for every already-priced feed log (so reversal on edit stays correct).
INSERT INTO "FeedConsumption" ("id","dailyLogId","batchId","receiptId","feedProductId","quantityKg","unitCostPerKg","isEstimate","kind")
SELECT 'legacy_' || d."id", d."id", d."batchId", NULL, d."feedProductId", d."feedActualKg",
       d."feedCost" / d."feedActualKg", false, 'LEGACY'
FROM "DailyLog" d
WHERE d."feedCost" IS NOT NULL AND d."feedProductId" IS NOT NULL AND d."feedActualKg" > 0;

-- Flag the two confirmed test batches on pond 001 (owner-confirmed) and that pond's test rates.
UPDATE "PondRate" SET "isTest" = true
WHERE "pondId" IN (SELECT "pondId" FROM "Batch" WHERE "id" IN ('cmxgaymlc0004jr083knwmgs4','cmxgavxd60001la08h4ixzwmm'));
UPDATE "Batch" SET "isTest" = true
WHERE "id" IN ('cmxgaymlc0004jr083knwmgs4','cmxgavxd60001la08h4ixzwmm');
