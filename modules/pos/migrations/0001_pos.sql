-- Point of sale: registers, cash sessions, and paid orders (sales and refunds) with their payments.
CREATE TABLE pos_register (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  name text NOT NULL,
  default_tax_rate numeric(7, 4) NOT NULL DEFAULT 0 CHECK (default_tax_rate >= 0 AND default_tax_rate <= 100),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, outlet_id, name),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id)
);

-- A shift at one register: opened with a cash float, closed with a count.
CREATE TABLE pos_session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  register_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  number text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opening_cash numeric(20, 2) NOT NULL CHECK (opening_cash >= 0),
  opened_by uuid NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  expected_cash numeric(20, 2),
  counted_cash numeric(20, 2) CHECK (counted_cash >= 0),
  closed_by uuid,
  closed_at timestamptz,
  note text,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, register_id) REFERENCES pos_register (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, opened_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, closed_by) REFERENCES app_user (tenant_id, id),
  CHECK ((status = 'open') = (closed_at IS NULL))
);
-- One open shift per register.
CREATE UNIQUE INDEX pos_session_one_open ON pos_session (tenant_id, register_id) WHERE status = 'open';

CREATE TABLE pos_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  number text NOT NULL,
  kind text NOT NULL DEFAULT 'sale' CHECK (kind IN ('sale', 'refund')),
  refund_of uuid,
  customer_id uuid,
  subtotal numeric(20, 2) NOT NULL,
  tax_total numeric(20, 2) NOT NULL,
  total numeric(20, 2) NOT NULL CHECK (total >= 0),
  change_given numeric(20, 2) NOT NULL DEFAULT 0 CHECK (change_given >= 0),
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, session_id) REFERENCES pos_session (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, refund_of) REFERENCES pos_order (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id),
  CHECK ((kind = 'refund') = (refund_of IS NOT NULL))
);
CREATE INDEX pos_order_session_idx ON pos_order (tenant_id, session_id, created_at);

CREATE TABLE pos_line (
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
  refunded_qty numeric(24, 6) NOT NULL DEFAULT 0 CHECK (refunded_qty >= 0 AND refunded_qty <= qty),
  refund_of_line uuid,
  UNIQUE (tenant_id, id),
  UNIQUE (order_id, seq),
  FOREIGN KEY (tenant_id, order_id) REFERENCES pos_order (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, refund_of_line) REFERENCES pos_line (tenant_id, id)
);

CREATE TABLE pos_payment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  method text NOT NULL CHECK (method IN ('cash', 'card', 'mobile', 'other')),
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  reference text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id) REFERENCES pos_order (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pos_register', 'pos_session', 'pos_order', 'pos_line', 'pos_payment'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    -- Paid orders are history: they can be refunded, never edited or removed. Only the refunded counter on a line moves.
    REVOKE DELETE, TRUNCATE ON pos_session, pos_order, pos_line, pos_payment FROM meloo_app;
    REVOKE UPDATE ON pos_order, pos_payment FROM meloo_app;
    REVOKE UPDATE ON pos_line FROM meloo_app;
    GRANT UPDATE (refunded_qty) ON pos_line TO meloo_app;
  END IF;
END $$;
