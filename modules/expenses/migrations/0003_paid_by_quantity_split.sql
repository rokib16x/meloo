-- Kinds of expense with a fixed price per unit (mileage: so much per km): the claim gives a quantity and the amount follows.
ALTER TABLE expense_category ADD COLUMN unit_cost numeric(20, 2) CHECK (unit_cost IS NULL OR unit_cost > 0);
ALTER TABLE expense_category ADD COLUMN unit_label text CHECK (unit_label IS NULL OR btrim(unit_label) <> '');
-- A short reference code and a guideline shown on the claim form ("Hotel, plane ticket, taxi").
ALTER TABLE expense_category ADD COLUMN code text CHECK (code IS NULL OR btrim(code) <> '');
ALTER TABLE expense_category ADD COLUMN guideline text;

-- Who paid: the employee (paid back later) or the company (card or bank: nothing to pay back).
ALTER TABLE expense ADD COLUMN payer text NOT NULL DEFAULT 'employee' CHECK (payer IN ('employee', 'company'));
-- Quantity and unit price, for kinds with a fixed price. Ordinary claims keep quantity 1 and no unit price.
ALTER TABLE expense ADD COLUMN quantity numeric(14, 3) NOT NULL DEFAULT 1 CHECK (quantity > 0);
ALTER TABLE expense ADD COLUMN unit_price numeric(20, 2) CHECK (unit_price IS NULL OR unit_price > 0);
ALTER TABLE expense ADD COLUMN notes text;
-- A claim split into parts remembers the claim it came from.
ALTER TABLE expense ADD COLUMN split_from_id uuid;
ALTER TABLE expense ADD CONSTRAINT expense_split_from_fk FOREIGN KEY (tenant_id, split_from_id) REFERENCES expense (tenant_id, id) ON DELETE SET NULL (split_from_id);
CREATE INDEX expense_split_from_idx ON expense (split_from_id) WHERE split_from_id IS NOT NULL;
