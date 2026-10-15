-- Each installment is billed with one invoice.
ALTER TABLE int_installment ADD COLUMN invoice_id uuid;
ALTER TABLE int_installment ADD CONSTRAINT int_installment_invoice_fk FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id);
CREATE UNIQUE INDEX int_installment_one_invoice ON int_installment (tenant_id, invoice_id) WHERE invoice_id IS NOT NULL;
