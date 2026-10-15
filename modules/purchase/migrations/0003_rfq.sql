-- Requests for quotation: ask several suppliers the same question, record their prices, compare, and turn the winner into an order.
CREATE TABLE rfq (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'awarded', 'cancelled')),
  note text,
  awarded_supplier_id uuid,
  order_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, awarded_supplier_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id) REFERENCES purchase_order (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE TABLE rfq_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  rfq_id uuid NOT NULL,
  seq int NOT NULL,
  product_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  UNIQUE (tenant_id, id),
  UNIQUE (rfq_id, seq),
  FOREIGN KEY (tenant_id, rfq_id) REFERENCES rfq (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);
CREATE TABLE rfq_supplier (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  rfq_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, rfq_id, supplier_id),
  FOREIGN KEY (tenant_id, rfq_id) REFERENCES rfq (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES party (tenant_id, id)
);
CREATE TABLE rfq_quote (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  rfq_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  line_id uuid NOT NULL,
  unit_cost numeric(20, 4) NOT NULL CHECK (unit_cost >= 0),
  PRIMARY KEY (tenant_id, supplier_id, line_id),
  FOREIGN KEY (tenant_id, rfq_id, supplier_id) REFERENCES rfq_supplier (tenant_id, rfq_id, supplier_id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, line_id) REFERENCES rfq_line (tenant_id, id) ON DELETE CASCADE
);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rfq', 'rfq_line', 'rfq_supplier', 'rfq_quote'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
