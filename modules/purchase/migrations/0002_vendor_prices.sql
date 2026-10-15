-- What each supplier charges for a product, from which quantity, and how long they take.
CREATE TABLE vendor_price (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  supplier_id uuid NOT NULL,
  product_id uuid NOT NULL,
  min_qty numeric(24, 6) NOT NULL DEFAULT 1 CHECK (min_qty > 0),
  price numeric(20, 4) NOT NULL CHECK (price >= 0),
  lead_days int NOT NULL DEFAULT 0 CHECK (lead_days >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, supplier_id, product_id, min_qty),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);
ALTER TABLE vendor_price ENABLE ROW LEVEL SECURITY;
ALTER TABLE vendor_price FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON vendor_price USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
