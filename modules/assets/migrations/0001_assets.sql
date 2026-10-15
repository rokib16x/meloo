-- Fixed assets (vans, cold-room buildings, compressors...) with straight-line monthly depreciation booked to the ledger.

CREATE TABLE asset (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  category text NOT NULL DEFAULT 'other' CHECK (category IN ('vehicle', 'building', 'equipment', 'other')),
  cost numeric(20, 2) NOT NULL CHECK (cost > 0),
  salvage numeric(20, 2) NOT NULL DEFAULT 0 CHECK (salvage >= 0),
  acquired_on date NOT NULL,
  life_months int NOT NULL CHECK (life_months > 0 AND life_months <= 1200),
  asset_account_id uuid NOT NULL,
  accumulated_account_id uuid NOT NULL,
  expense_account_id uuid NOT NULL,
  tags jsonb NOT NULL DEFAULT '{}',              -- analytic tags carried by every depreciation entry (van, cold room, business line)
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disposed')),
  disposed_on date,
  purchase_booked boolean NOT NULL DEFAULT false, -- has the purchase itself been booked to the ledger (by a bill or here)?
  source_type text,
  source_id uuid,
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (salvage < cost),
  CHECK ((status = 'disposed') = (disposed_on IS NOT NULL)),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, asset_account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, accumulated_account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, expense_account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- One row per asset per month. The unique key makes running depreciation twice harmless.
CREATE TABLE asset_depreciation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  asset_id uuid NOT NULL,
  period_start date NOT NULL,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  move_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (asset_id, period_start),
  CHECK (period_start = date_trunc('month', period_start)::date),
  FOREIGN KEY (tenant_id, asset_id) REFERENCES asset (tenant_id, id),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['asset', 'asset_depreciation'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON asset_depreciation FROM meloo_app;
  END IF;
END $$;
