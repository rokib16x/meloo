-- Quotation templates, and optional lines: offered on a quote but not counted until the customer chooses them.
ALTER TABLE sales_line ADD COLUMN is_optional boolean NOT NULL DEFAULT false;
CREATE TABLE sales_template (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  validity_days int CHECK (validity_days IS NULL OR validity_days BETWEEN 1 AND 365),
  note text,
  -- [{ productId, qty, discountPct, taxRate, optional }]
  lines jsonb NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
ALTER TABLE sales_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_template FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sales_template USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
