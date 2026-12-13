-- Stage F: feeding schedule (AM/PM/both), open-ended feed holds, feed status/reason on logs.

ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'FEED_HOLD_PROLONGED';

ALTER TABLE "DailyLog" ADD COLUMN "feedPlanKg" DOUBLE PRECISION;
ALTER TABLE "DailyLog" ADD COLUMN "feedStatus" TEXT NOT NULL DEFAULT 'NORMAL';
ALTER TABLE "DailyLog" ADD COLUMN "feedReason" TEXT;
-- Before this stage the target WAS the plan.
UPDATE "DailyLog" SET "feedPlanKg" = "feedTargetKg" WHERE "feedPlanKg" IS NULL;

CREATE TABLE "FeedSchedule" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "meals" TEXT NOT NULL,
    "rationPct" DOUBLE PRECISION NOT NULL DEFAULT 100,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FeedSchedule_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FeedSchedule_batchId_effectiveFrom_idx" ON "FeedSchedule"("batchId", "effectiveFrom");
ALTER TABLE "FeedSchedule" ADD CONSTRAINT "FeedSchedule_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FeedHold" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "startedOn" DATE NOT NULL,
    "endedOn" DATE,
    "levelPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "rampPcts" TEXT,
    "startedById" TEXT NOT NULL,
    "endedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FeedHold_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FeedHold_batchId_startedOn_idx" ON "FeedHold"("batchId", "startedOn");
ALTER TABLE "FeedHold" ADD CONSTRAINT "FeedHold_batchId_fkey"
  FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
