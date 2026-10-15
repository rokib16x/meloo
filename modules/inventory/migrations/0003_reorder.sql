-- Reorder points: the least a company wants on hand for a product, and how much to order when it falls below.
CREATE TABLE reorder_point (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  min_qty numeric(20, 4) NOT NULL CHECK (min_qty >= 0),
  reorder_qty numeric(20, 4) NOT NULL DEFAULT 0 CHECK (reorder_qty >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, product_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);
ALTER TABLE reorder_point ENABLE ROW LEVEL SECURITY;
ALTER TABLE reorder_point FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON reorder_point USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
