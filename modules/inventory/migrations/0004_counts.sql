-- Stock counts: a sheet for one place with what the books expect, what people counted, and the difference applied afterwards.
CREATE TABLE count_session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  location_id uuid NOT NULL,
  number text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'applied', 'cancelled')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  applied_by uuid,
  applied_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES location (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, applied_by) REFERENCES app_user (tenant_id, id)
);
CREATE TABLE count_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  product_id uuid NOT NULL,
  lot_id uuid,
  -- What the books said when the sheet was made.
  expected numeric(24, 6) NOT NULL,
  -- NULL until someone counts it.
  counted numeric(24, 6) CHECK (counted >= 0),
  applied boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES count_session (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, lot_id) REFERENCES lot (tenant_id, id)
);
CREATE UNIQUE INDEX count_line_unique ON count_line (tenant_id, session_id, product_id, COALESCE(lot_id, '00000000-0000-0000-0000-000000000000'::uuid));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['count_session', 'count_line'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
