-- Gusto Ops: clear the operating records and start over.
--
-- REMOVES: batches and everything under them (daily logs, growth checks, harvests, transfers, costs, pond bills, alerts, batch tasks),
--          sales with their lines and payments, input receipts with their payments and feed usage, expenses, shared expenses,
--          invoice counters (invoice numbers start again at 0001).
-- KEEPS:   farm, sites, ponds and pond rates, users and access, vendors, buyers, feed products, settings, task templates,
--          memos, attendance, WhatsApp messages, and the whole audit log (a "reset" entry with the row counts is added).
--
-- HOW TO RUN
--   1. In Neon, make a snapshot or a branch of production first (your undo button).
--   2. Open the Neon SQL editor on the production branch and paste this whole file.
--   3. Change 'NO' to 'YES-RESET-GUSTO' on the SET LOCAL line below, then run it once.
--   Everything runs as one transaction: if anything fails, nothing changes.

BEGIN;

SET LOCAL gusto.confirm = 'NO';

DO $$
BEGIN
  IF current_setting('gusto.confirm', true) IS DISTINCT FROM 'YES-RESET-GUSTO' THEN
    RAISE EXCEPTION 'Reset not confirmed. Change NO to YES-RESET-GUSTO on the SET LOCAL line to run it.';
  END IF;
END $$;

-- Record what is about to go, in the audit log that stays.
INSERT INTO "AuditLog" ("id", "entity", "entityId", "action", "userId", "beforeJson")
SELECT gen_random_uuid()::text, 'System', 'reset', 'reset_operational_data', NULL,
  jsonb_build_object(
    'batches', (SELECT count(*) FROM "Batch"), 'sales', (SELECT count(*) FROM "Sale"), 'payments', (SELECT count(*) FROM "Payment"),
    'harvests', (SELECT count(*) FROM "HarvestEvent"), 'dailyLogs', (SELECT count(*) FROM "DailyLog"),
    'inputReceipts', (SELECT count(*) FROM "InputReceipt"), 'expenses', (SELECT count(*) FROM "Expense"),
    'at', now());

-- Money in and out, children before parents.
DELETE FROM "Payment";
DELETE FROM "SaleLine";
DELETE FROM "Sale";
DELETE FROM "FeedConsumption";
DELETE FROM "InputPayment";
DELETE FROM "InputReceipt";
DELETE FROM "Expense";
DELETE FROM "SharedExpense";
DELETE FROM "InvoiceCounter";

-- Fish records.
DELETE FROM "HarvestCost";
DELETE FROM "HarvestLine";
DELETE FROM "HarvestEvent";
DELETE FROM "BatchTransfer";
DELETE FROM "CostRecord";
DELETE FROM "PondBill";
DELETE FROM "AlertDelivery";
DELETE FROM "Alert";
DELETE FROM "Task" WHERE "batchId" IS NOT NULL;
DELETE FROM "DailyLog";
DELETE FROM "GrowthCheck";
DELETE FROM "BatchOnboarding";
DELETE FROM "BatchCloseOut";
DELETE FROM "FeedHold";
DELETE FROM "FeedSchedule";
DELETE FROM "Batch";

-- Prove it before committing: every one of these must be 0.
DO $$
DECLARE n int;
BEGIN
  SELECT (SELECT count(*) FROM "Batch") + (SELECT count(*) FROM "Sale") + (SELECT count(*) FROM "Payment") + (SELECT count(*) FROM "HarvestEvent")
       + (SELECT count(*) FROM "DailyLog") + (SELECT count(*) FROM "InputReceipt") + (SELECT count(*) FROM "Expense") + (SELECT count(*) FROM "Task" WHERE "batchId" IS NOT NULL)
    INTO n;
  IF n <> 0 THEN RAISE EXCEPTION 'Reset left % rows behind; nothing was changed.', n; END IF;
END $$;

COMMIT;
