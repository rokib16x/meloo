-- Amended VAT returns: a document dated inside a filed period, posted after the return was filed, leaves VAT in the
-- accounts at the period end. An amendment for the latest return books that difference into the settlement account,
-- dated the period end, as a return of its own that points at the one it amends. A filed return still never changes.
ALTER TABLE tax_return ADD COLUMN amends_id uuid;
ALTER TABLE tax_return ADD FOREIGN KEY (tenant_id, amends_id) REFERENCES tax_return (tenant_id, id);
ALTER TABLE tax_return DROP CONSTRAINT tax_return_tenant_id_period_to_key;
CREATE UNIQUE INDEX tax_return_period ON tax_return (tenant_id, period_to) WHERE amends_id IS NULL;
