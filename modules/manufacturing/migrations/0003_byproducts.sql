-- By-products: extra products a bill of materials also yields, taking a share of the cost of the parts.
CREATE TABLE mrp_bom_byproduct (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  bom_id uuid NOT NULL,
  product_id uuid NOT NULL,
  -- How much of it one batch (the quantity the bill makes) yields.
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  -- Percent of the parts' cost that belongs to this by-product rather than to the main product.
  cost_share_pct numeric(5, 2) NOT NULL DEFAULT 0 CHECK (cost_share_pct >= 0 AND cost_share_pct <= 100),
  UNIQUE (tenant_id, id),
  UNIQUE (bom_id, product_id),
  FOREIGN KEY (tenant_id, bom_id) REFERENCES mrp_bom (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);
ALTER TABLE mrp_bom_byproduct ENABLE ROW LEVEL SECURITY;
ALTER TABLE mrp_bom_byproduct FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mrp_bom_byproduct USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
