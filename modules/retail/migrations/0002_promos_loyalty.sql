-- Promotions (a percent or amount off a product, for a period) and loyalty points (earned on sales, kept as a ledger).
CREATE TABLE retail_promo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  product_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('percent', 'amount')),
  value numeric(20, 4) NOT NULL CHECK (value > 0),
  min_qty numeric(24, 6) NOT NULL DEFAULT 1 CHECK (min_qty > 0),
  starts_on date,
  ends_on date,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  CHECK (kind <> 'percent' OR value <= 100),
  CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on)
);

CREATE TABLE retail_loyalty_setting (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  -- Spend this much to earn one point.
  spend_per_point numeric(20, 4) NOT NULL DEFAULT 100 CHECK (spend_per_point > 0),
  -- One point is worth this much when a person gives a loyalty discount by hand.
  point_value numeric(20, 4) NOT NULL DEFAULT 1 CHECK (point_value >= 0)
);

CREATE TABLE retail_loyalty_entry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  party_id uuid NOT NULL,
  points int NOT NULL CHECK (points <> 0),
  reason text NOT NULL CHECK (reason IN ('sale', 'refund', 'redeem', 'adjust')),
  order_id uuid,
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
-- A sale or refund earns once, however many times its event runs.
CREATE UNIQUE INDEX retail_loyalty_once ON retail_loyalty_entry (tenant_id, order_id, reason) WHERE order_id IS NOT NULL;
CREATE INDEX retail_loyalty_party ON retail_loyalty_entry (tenant_id, party_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['retail_promo', 'retail_loyalty_setting', 'retail_loyalty_entry'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON retail_loyalty_entry FROM meloo_app;
  END IF;
END $$;
