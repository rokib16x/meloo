-- Each time an invoice or credit note is emailed to the customer (or a bill noted as sent). Posted invoices stay frozen;
-- "sent" and "not sent" are read from here.
CREATE TABLE invoice_send (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL,
  to_email text NOT NULL,
  subject text NOT NULL,
  sent_by uuid NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, sent_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX invoice_send_invoice_idx ON invoice_send (tenant_id, invoice_id, sent_at DESC);
ALTER TABLE invoice_send ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_send FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON invoice_send USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
