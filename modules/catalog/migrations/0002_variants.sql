-- Product variants: one template (a T-shirt) with its attributes (size, colour), and one real product per combination.
CREATE TABLE product_template (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  base_sku text NOT NULL CHECK (btrim(base_sku) <> ''),
  category_id uuid,
  uom_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'goods' CHECK (kind IN ('goods', 'service')),
  sale_price numeric(20, 4) NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  cost numeric(20, 4) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  tracking text NOT NULL DEFAULT 'none' CHECK (tracking IN ('none', 'lot', 'lot_expiry')),
  -- { "Size": ["S", "M"], "Colour": ["Red"] }
  attributes jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, base_sku),
  FOREIGN KEY (tenant_id, category_id) REFERENCES product_category (tenant_id, id),
  FOREIGN KEY (tenant_id, uom_id) REFERENCES uom (tenant_id, id)
);
ALTER TABLE product ADD COLUMN template_id uuid;
ALTER TABLE product ADD COLUMN variant_label text;
ALTER TABLE product ADD FOREIGN KEY (tenant_id, template_id) REFERENCES product_template (tenant_id, id);
CREATE INDEX product_template_idx ON product (tenant_id, template_id) WHERE template_id IS NOT NULL;
ALTER TABLE product_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_template FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON product_template USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
