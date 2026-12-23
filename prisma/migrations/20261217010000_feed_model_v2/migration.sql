-- Feed model v2: flexible day/evening split, batch stage and targets (DailyLog.waterTempC already exists).
-- Plus audit-driven data fixes (idempotent and conservative).

ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'TEMP_OUT_OF_RANGE';

ALTER TABLE "FeedSchedule" ADD COLUMN "amSharePct" DOUBLE PRECISION;
ALTER TABLE "Batch" ADD COLUMN "stage" TEXT NOT NULL DEFAULT 'GROW_OUT';
ALTER TABLE "Batch" ADD COLUMN "targetWeightG" DOUBLE PRECISION;
ALTER TABLE "Batch" ADD COLUMN "rationFactor" DOUBLE PRECISION;

-- 1) Active batches whose latest measured weight is under 25 g are nursery batches.
UPDATE "Batch" b SET "stage" = 'NURSERY', "targetWeightG" = COALESCE(b."targetWeightG", 15)
WHERE b.status IN ('ACTIVE', 'HARVESTING') AND COALESCE(
  (SELECT g."meanWeightG" FROM "GrowthCheck" g WHERE g."batchId" = b.id ORDER BY g."dayNumber" DESC LIMIT 1),
  b."avgStartWeightG") < 25;

-- 2) Weigh tasks marked COMPLETED with no growth check within 7 days of their target day had no weights
--    recorded. Reclassify them as SKIPPED (kept for the record, no longer counted as done).
UPDATE "Task" t SET status = 'SKIPPED',
  notes = CASE WHEN t.notes IS NULL OR t.notes = '' THEN '' ELSE t.notes || ' | ' END
          || 'Reclassified: completed without a recorded weight sample'
WHERE t.type::text = 'WEIGH' AND t.status::text = 'COMPLETED' AND t."batchId" IS NOT NULL
  AND substring(t.title from 'Day (\d+)') IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "GrowthCheck" g
    WHERE g."batchId" = t."batchId" AND abs(g."dayNumber" - substring(t.title from 'Day (\d+)')::int) <= 7);
