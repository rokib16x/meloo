-- An invoice or bill line can be shared across several tags of a category itself (a split on the line), like the document.
ALTER TABLE invoice_line ADD COLUMN split jsonb NOT NULL DEFAULT '{}';

-- Distribution models matched by product: "every line selling Cold storage rent goes to Cold storage". They fill a line's
-- category when neither the line nor the document tags it, before the account and partner models of the ledger.
CREATE TABLE analytic_product_model (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  dimension_id uuid NOT NULL,
  product_id uuid NOT NULL,
  distribution jsonb NOT NULL CHECK (jsonb_typeof(distribution) = 'array' AND jsonb_array_length(distribution) BETWEEN 1 AND 20),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, dimension_id) REFERENCES analytic_dimension (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE UNIQUE INDEX analytic_product_model_match ON analytic_product_model (tenant_id, dimension_id, product_id) WHERE is_active;
ALTER TABLE analytic_product_model ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytic_product_model FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON analytic_product_model USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
