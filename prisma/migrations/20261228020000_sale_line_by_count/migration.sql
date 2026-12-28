-- Sales of juveniles by count: a line can be priced per fish instead of per kg. Existing lines stay per kg.
ALTER TABLE "SaleLine" ADD COLUMN "priceBasis" TEXT NOT NULL DEFAULT 'KG';
ALTER TABLE "SaleLine" ADD COLUMN "fishCount" INTEGER;
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_price_basis_check" CHECK ("priceBasis" IN ('KG', 'FISH'));
ALTER TABLE "SaleLine" ADD CONSTRAINT "SaleLine_fish_count_check" CHECK ("priceBasis" = 'KG' OR ("fishCount" IS NOT NULL AND "fishCount" > 0));
