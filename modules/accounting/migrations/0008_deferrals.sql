-- Deferred revenue and prepaid expenses: an amount already booked to a balance sheet account is recognised in the profit and loss month by month.
CREATE TABLE deferral (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  -- revenue: money received for the future (deferred revenue, a liability) is turned into income. expense: money paid ahead (prepaid, an asset) is turned into cost.
  kind text NOT NULL CHECK (kind IN ('revenue', 'expense')),
  total numeric(20, 2) NOT NULL CHECK (total > 0),
  -- First day of the first month recognised.
  start_month date NOT NULL CHECK (extract(day FROM start_month) = 1),
  months int NOT NULL CHECK (months BETWEEN 2 AND 120),
  balance_account_id uuid NOT NULL,
  pl_account_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  party_id uuid,
  ref text,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'done', 'cancelled')),
  recognised_count int NOT NULL DEFAULT 0 CHECK (recognised_count BETWEEN 0 AND 120),
  last_error text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (balance_account_id <> pl_account_id),
  FOREIGN KEY (tenant_id, balance_account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, pl_account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- One row per month recognised, with the entry that booked it. The key makes recognising a month twice impossible.
CREATE TABLE deferral_run (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  deferral_id uuid NOT NULL,
  seq int NOT NULL CHECK (seq >= 1),
  month date NOT NULL,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  move_id uuid NOT NULL,
  PRIMARY KEY (deferral_id, seq),
  FOREIGN KEY (tenant_id, deferral_id) REFERENCES deferral (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['deferral', 'deferral_run'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
