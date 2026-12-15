-- Floating-point residue (e.g. -1.7763568394002505e-15 kg left on a receipt, 32.900000000000006 kg of stock)
-- comes from decimal arithmetic on float columns. Normalise at the database so EVERY code path is covered:
-- values within 1e-6 of zero become exactly 0; everything else is rounded to 6 decimals.

CREATE OR REPLACE FUNCTION normalize_feed_qty() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'InputReceipt' THEN
    IF NEW."remainingQty" IS NOT NULL THEN
      IF abs(NEW."remainingQty") < 0.000001 THEN NEW."remainingQty" := 0;
      ELSE NEW."remainingQty" := round(NEW."remainingQty"::numeric, 6)::double precision;
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'FeedProduct' THEN
    IF abs(NEW."stockKg") < 0.000001 THEN NEW."stockKg" := 0;
    ELSE NEW."stockKg" := round(NEW."stockKg"::numeric, 6)::double precision;
    END IF;
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

-- Clean existing values first (touches only rows that actually carry residue).
UPDATE "InputReceipt"
SET "remainingQty" = CASE WHEN abs("remainingQty") < 0.000001 THEN 0 ELSE round("remainingQty"::numeric, 6)::double precision END
WHERE "remainingQty" IS NOT NULL
  AND "remainingQty" <> CASE WHEN abs("remainingQty") < 0.000001 THEN 0 ELSE round("remainingQty"::numeric, 6)::double precision END;

UPDATE "FeedProduct"
SET "stockKg" = CASE WHEN abs("stockKg") < 0.000001 THEN 0 ELSE round("stockKg"::numeric, 6)::double precision END
WHERE "stockKg" <> CASE WHEN abs("stockKg") < 0.000001 THEN 0 ELSE round("stockKg"::numeric, 6)::double precision END;

CREATE TRIGGER "InputReceipt_normalize_qty" BEFORE INSERT OR UPDATE OF "remainingQty" ON "InputReceipt"
  FOR EACH ROW EXECUTE FUNCTION normalize_feed_qty();
CREATE TRIGGER "FeedProduct_normalize_stock" BEFORE INSERT OR UPDATE OF "stockKg" ON "FeedProduct"
  FOR EACH ROW EXECUTE FUNCTION normalize_feed_qty();
