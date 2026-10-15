-- Cold storage rental: clients keep their own goods in our rooms and are billed by room, by weight, or both.
-- The client's goods live in an inventory location owned by the client, so they never enter our own stock valuation.

CREATE TABLE storage_room (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  capacity_kg numeric(20, 3) CHECK (capacity_kg IS NULL OR capacity_kg > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, outlet_id, name),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id)
);

CREATE TABLE storage_contract (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  client_id uuid NOT NULL,
  room_id uuid,
  location_id uuid NOT NULL,                   -- where the client's goods are held (owned by the client)
  mode text NOT NULL CHECK (mode IN ('room', 'weight', 'both')),
  monthly_rent numeric(20, 2) NOT NULL DEFAULT 0 CHECK (monthly_rent >= 0),
  discount_pct numeric(7, 4) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  rate_per_kg_day numeric(20, 4) NOT NULL DEFAULT 0 CHECK (rate_per_kg_day >= 0),
  tax_rate numeric(7, 4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  start_date date NOT NULL,
  end_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  tags jsonb NOT NULL DEFAULT '{}',            -- analytic tags for its invoices (business line, cold room)
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, location_id),
  CHECK (end_date IS NULL OR end_date >= start_date),
  CHECK (mode = 'weight' OR monthly_rent > 0),
  CHECK (mode = 'room' OR rate_per_kg_day > 0),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, room_id) REFERENCES storage_room (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES location (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- The weight held for a client on a day (end of day, UTC), kept as evidence for the invoice.
CREATE TABLE storage_snapshot (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  contract_id uuid NOT NULL,
  day date NOT NULL,
  kg numeric(20, 3) NOT NULL CHECK (kg >= 0),
  taken_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (contract_id, day),
  FOREIGN KEY (tenant_id, contract_id) REFERENCES storage_contract (tenant_id, id)
);

-- Loading, handling and other one-off charges billed to the client with the next invoice.
CREATE TABLE storage_charge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  charge_date date NOT NULL,
  label text NOT NULL CHECK (btrim(label) <> ''),
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'billed')),
  invoice_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK ((status = 'billed') = (invoice_id IS NOT NULL)),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, contract_id) REFERENCES storage_contract (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- One row per monthly bill, with the rates and figures that were applied.
CREATE TABLE storage_invoice_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  contract_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  billable_days int NOT NULL,
  kg_days numeric(24, 3) NOT NULL DEFAULT 0,
  applied_monthly_rent numeric(20, 2) NOT NULL,
  applied_discount_pct numeric(7, 4) NOT NULL,
  applied_rate_per_kg_day numeric(20, 4) NOT NULL,
  rent_amount numeric(20, 2) NOT NULL DEFAULT 0,
  weight_amount numeric(20, 2) NOT NULL DEFAULT 0,
  extras_amount numeric(20, 2) NOT NULL DEFAULT 0,
  invoice_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (contract_id, period_start),
  CHECK (period_end >= period_start),
  FOREIGN KEY (tenant_id, contract_id) REFERENCES storage_contract (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['storage_room', 'storage_contract', 'storage_snapshot', 'storage_charge', 'storage_invoice_run'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    -- Billing history is permanent.
    REVOKE UPDATE, DELETE, TRUNCATE ON storage_invoice_run FROM meloo_app;
  END IF;
END $$;
