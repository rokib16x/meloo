-- Putaway rules: goods received at one place are sent on to the right shelf or room for what they are.
CREATE TABLE putaway_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  -- Where the goods are received.
  from_location_id uuid NOT NULL,
  -- A product, or a category of products, or neither (everything received there). A product's own rule wins over its category's.
  product_id uuid,
  category_id uuid,
  to_location_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (product_id IS NULL OR category_id IS NULL),
  CHECK (from_location_id <> to_location_id),
  FOREIGN KEY (tenant_id, from_location_id) REFERENCES location (tenant_id, id),
  FOREIGN KEY (tenant_id, to_location_id) REFERENCES location (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES product_category (tenant_id, id)
);
CREATE UNIQUE INDEX putaway_rule_scope ON putaway_rule (tenant_id, from_location_id, COALESCE(product_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(category_id, '00000000-0000-0000-0000-000000000000'::uuid));
ALTER TABLE putaway_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE putaway_rule FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON putaway_rule USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
