-- Additive only. Reversed payments are kept (never deleted) and excluded from every total in code.
ALTER TABLE "Payment"      ADD COLUMN "reversedAt" TIMESTAMP(3), ADD COLUMN "reversedById" TEXT, ADD COLUMN "reverseReason" TEXT;
ALTER TABLE "InputPayment" ADD COLUMN "reversedAt" TIMESTAMP(3), ADD COLUMN "reversedById" TEXT, ADD COLUMN "reverseReason" TEXT;
ALTER TABLE "Expense"      ADD COLUMN "receiptUrl" TEXT;
