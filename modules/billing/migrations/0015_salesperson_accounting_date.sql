-- Invoices get a salesperson (who sold it: the person who made the sales order, or who wrote the invoice) and, for when
-- a bill arrives after the period it belongs to has been reported, an accounting date: the date the ledger entry and
-- the VAT figures use. Left empty, the accounting date is the invoice date.
ALTER TABLE invoice ADD COLUMN salesperson_id uuid;
ALTER TABLE invoice ADD COLUMN accounting_date date;
ALTER TABLE invoice ADD FOREIGN KEY (tenant_id, salesperson_id) REFERENCES app_user (tenant_id, id);
CREATE INDEX invoice_salesperson_idx ON invoice (tenant_id, salesperson_id) WHERE salesperson_id IS NOT NULL;

-- Customer documents written so far: whoever made them sold them. Only this new column changes, so the posted-document
-- guard is set aside for the one statement.
ALTER TABLE invoice DISABLE TRIGGER invoice_update_guard;
UPDATE invoice SET salesperson_id = created_by WHERE kind IN ('out_invoice', 'out_refund') AND salesperson_id IS NULL AND created_by IS NOT NULL;
ALTER TABLE invoice ENABLE TRIGGER invoice_update_guard;
