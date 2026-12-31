-- Additive: lets an expense logged offline be resent safely (same key = same expense).
ALTER TABLE "Expense" ADD COLUMN "clientId" TEXT;
CREATE UNIQUE INDEX "Expense_clientId_key" ON "Expense"("clientId");
