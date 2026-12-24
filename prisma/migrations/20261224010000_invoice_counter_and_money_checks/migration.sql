-- Sequential invoice numbers (INV-2026-0001) and database-level guards on money columns.
-- Existing invoices keep their numbers. Every check below was verified against production data before writing it.

CREATE TABLE "InvoiceCounter" (
    "farmId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "lastNo" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "InvoiceCounter_pkey" PRIMARY KEY ("farmId","year")
);

ALTER TABLE "InvoiceCounter" ADD CONSTRAINT "InvoiceCounter_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Sale" ADD CONSTRAINT "Sale_money_check" CHECK ("totalAmount" >= 0 AND "paidAmount" >= 0 AND "paidAmount" <= "totalAmount" + 0.01);
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amount_check" CHECK ("amount" > 0);
ALTER TABLE "InputReceipt" ADD CONSTRAINT "InputReceipt_money_check" CHECK ("totalAmount" >= 0 AND "paidAmount" >= 0 AND "paidAmount" <= "totalAmount" + 0.01);
ALTER TABLE "InputPayment" ADD CONSTRAINT "InputPayment_amount_check" CHECK ("amount" > 0);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_amount_check" CHECK ("amount" > 0);
