-- Expense details: record why an expense was rejected or reversed. Additive.
ALTER TABLE "Expense" ADD COLUMN "decisionNote" TEXT;
