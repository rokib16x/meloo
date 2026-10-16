-- Making things: a bill of materials says what goes into a product; a manufacturing order makes some of it, using up the parts and adding the product to stock.
CREATE TABLE mrp_bom (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  product_id uuid NOT NULL,
  -- How many units of the product these parts make.
  qty_produced numeric(24, 6) NOT NULL DEFAULT 1 CHECK (qty_produced > 0),
  note text,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE mrp_bom_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  bom_id uuid NOT NULL,
  product_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  seq int NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (bom_id, product_id),
  FOREIGN KEY (tenant_id, bom_id) REFERENCES mrp_bom (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

CREATE TABLE mrp_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  bom_id uuid NOT NULL,
  product_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  -- The stock location the parts come from and the product goes to.
  location_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'confirmed', 'done', 'cancelled')),
  scheduled_date date,
  deadline date,
  note text,
  -- Batch details for the finished product when it is tracked by batch.
  lot_code text,
  expiry_date date,
  done_at timestamptz,
  -- What the parts cost, and so what the finished goods are valued at.
  total_cost numeric(20, 2),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, bom_id) REFERENCES mrp_bom (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES location (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX mrp_order_state_idx ON mrp_order (tenant_id, state, scheduled_date);

-- The parts an order needs, worked out when it is confirmed so later changes to the bill do not change it.
CREATE TABLE mrp_order_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  qty_needed numeric(24, 6) NOT NULL CHECK (qty_needed > 0),
  seq int NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (order_id, product_id),
  FOREIGN KEY (tenant_id, order_id) REFERENCES mrp_order (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mrp_bom', 'mrp_bom_line', 'mrp_order', 'mrp_order_line'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
