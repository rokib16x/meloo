-- Sharing a quote with the customer by a private link, and their acceptance of it.
CREATE TABLE quote_share (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  accepted_name text,
  accepted_from text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id) REFERENCES sales_order (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX quote_share_order_idx ON quote_share (tenant_id, order_id);
ALTER TABLE quote_share ENABLE ROW LEVEL SECURITY;
ALTER TABLE quote_share FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON quote_share USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
