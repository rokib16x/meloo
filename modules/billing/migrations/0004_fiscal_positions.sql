-- Fiscal positions: a customer or supplier whose invoices swap one tax rate for another (exports at 0%, a tax-free zone).
CREATE TABLE fiscal_position (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);
CREATE TABLE fiscal_position_map (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  position_id uuid NOT NULL,
  from_rate numeric(7, 4) NOT NULL,
  to_rate numeric(7, 4) NOT NULL CHECK (to_rate >= 0 AND to_rate <= 100),
  PRIMARY KEY (tenant_id, position_id, from_rate),
  FOREIGN KEY (tenant_id, position_id) REFERENCES fiscal_position (tenant_id, id) ON DELETE CASCADE
);
CREATE TABLE party_fiscal_position (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  party_id uuid NOT NULL,
  position_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, party_id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, position_id) REFERENCES fiscal_position (tenant_id, id)
);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fiscal_position', 'fiscal_position_map', 'party_fiscal_position'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
