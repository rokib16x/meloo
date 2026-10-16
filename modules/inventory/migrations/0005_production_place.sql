-- A virtual place for manufacturing: components go into it when an order is made, finished goods come out of it.
DO $$
DECLARE c text;
BEGIN
  SELECT conname INTO c FROM pg_constraint WHERE conrelid = 'location'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%adjustment%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE location DROP CONSTRAINT %I', c); END IF;
END $$;
ALTER TABLE location ADD CONSTRAINT location_kind_check CHECK (kind IN ('internal', 'supplier', 'customer', 'adjustment', 'production'));
