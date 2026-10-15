CREATE TABLE purchase_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  number text NOT NULL,
  supplier_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'received', 'done', 'cancelled')),
  order_date date NOT NULL DEFAULT current_date,
  expected_date date,
  note text,
  subtotal numeric(20, 2) NOT NULL DEFAULT 0,
  tax_total numeric(20, 2) NOT NULL DEFAULT 0,
  total numeric(20, 2) NOT NULL DEFAULT 0,
  created_by uuid NOT NULL,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX purchase_order_status_idx ON purchase_order (tenant_id, status, order_date DESC);

CREATE TABLE purchase_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  seq int NOT NULL,
  product_id uuid NOT NULL,
  description text,
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  unit_cost numeric(20, 4) NOT NULL CHECK (unit_cost >= 0),
  tax_rate numeric(7, 4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  line_subtotal numeric(20, 2) GENERATED ALWAYS AS (round(qty * unit_cost, 2)) STORED,
  tax_amount numeric(20, 2) GENERATED ALWAYS AS (round(round(qty * unit_cost, 2) * tax_rate / 100, 2)) STORED,
  qty_received numeric(24, 6) NOT NULL DEFAULT 0 CHECK (qty_received >= 0 AND qty_received <= qty),
  qty_billed numeric(24, 6) NOT NULL DEFAULT 0 CHECK (qty_billed >= 0 AND qty_billed <= qty),
  UNIQUE (tenant_id, id),
  UNIQUE (order_id, seq),
  FOREIGN KEY (tenant_id, order_id) REFERENCES purchase_order (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

CREATE TRIGGER purchase_line_guard BEFORE INSERT OR UPDATE OR DELETE ON purchase_line
  FOR EACH ROW -- Generated columns are not yet computed inside BEFORE triggers, so they are ignored in the comparison
  -- (they derive from qty/unit_cost/tax_rate, which are compared).
  EXECUTE FUNCTION doc_lines_guard('purchase_order', 'order_id', 'qty_received', 'qty_billed', 'line_subtotal', 'tax_amount');
CREATE TRIGGER purchase_order_delete_guard BEFORE DELETE ON purchase_order
  FOR EACH ROW EXECUTE FUNCTION doc_delete_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['purchase_order', 'purchase_line'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
