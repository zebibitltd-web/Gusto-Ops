-- Stage C: one bill per pond+batch+month+type, and site-level shared expense events. Additive/safe.

DROP INDEX "PondBill_pondId_month_type_key";
CREATE UNIQUE INDEX "PondBill_pondId_batchId_month_type_key" ON "PondBill"("pondId", "batchId", "month", "type");

CREATE TABLE "SharedExpense" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "litres" DOUBLE PRECISION,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "voidReason" TEXT,
    "allocatedAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    CONSTRAINT "SharedExpense_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SharedExpense_siteId_date_idx" ON "SharedExpense"("siteId", "date");
ALTER TABLE "SharedExpense" ADD CONSTRAINT "SharedExpense_siteId_fkey"
  FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
