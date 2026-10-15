CREATE TABLE sales_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  number text NOT NULL,
  customer_id uuid NOT NULL,
  -- draft is a quote; confirmed is a firm order; delivered = all goods delivered; done = delivered and invoiced.
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'delivered', 'done', 'cancelled')),
  order_date date NOT NULL DEFAULT current_date,
  valid_until date,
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
  FOREIGN KEY (tenant_id, customer_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX sales_order_status_idx ON sales_order (tenant_id, status, order_date DESC);

CREATE TABLE sales_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  seq int NOT NULL,
  product_id uuid NOT NULL,
  description text,
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  unit_price numeric(20, 4) NOT NULL CHECK (unit_price >= 0),
  discount_pct numeric(7, 4) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  tax_rate numeric(7, 4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  line_subtotal numeric(20, 2) GENERATED ALWAYS AS (round(qty * unit_price * (1 - discount_pct / 100), 2)) STORED,
  tax_amount numeric(20, 2) GENERATED ALWAYS AS (round(round(qty * unit_price * (1 - discount_pct / 100), 2) * tax_rate / 100, 2)) STORED,
  qty_delivered numeric(24, 6) NOT NULL DEFAULT 0 CHECK (qty_delivered >= 0 AND qty_delivered <= qty),
  qty_invoiced numeric(24, 6) NOT NULL DEFAULT 0 CHECK (qty_invoiced >= 0 AND qty_invoiced <= qty),
  UNIQUE (tenant_id, id),
  UNIQUE (order_id, seq),
  FOREIGN KEY (tenant_id, order_id) REFERENCES sales_order (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

-- Generated columns are not computed yet inside BEFORE triggers, so they are listed with the progress counters.
CREATE TRIGGER sales_line_guard BEFORE INSERT OR UPDATE OR DELETE ON sales_line
  FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('sales_order', 'order_id', 'qty_delivered', 'qty_invoiced', 'line_subtotal', 'tax_amount');
CREATE TRIGGER sales_order_delete_guard BEFORE DELETE ON sales_order
  FOR EACH ROW EXECUTE FUNCTION doc_delete_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_order', 'sales_line'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
