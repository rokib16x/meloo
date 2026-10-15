-- Freezer vans, trips, trip costs, and crew pay per trip.
-- Every cost and every crew payment is booked tagged with the van, so profit per van comes from the ledger.

CREATE TABLE vehicle (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  reg_no text NOT NULL CHECK (btrim(reg_no) <> ''),
  name text,
  capacity_kg numeric(20, 3) CHECK (capacity_kg IS NULL OR capacity_kg > 0),
  purchase_cost numeric(20, 2) NOT NULL DEFAULT 0 CHECK (purchase_cost >= 0),
  purchased_on date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold')),
  tag_value_id uuid NOT NULL,                    -- this van's value in the "vehicle" tag category
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, reg_no),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, tag_value_id) REFERENCES analytic_value (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE trip (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  number text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'done')),
  vehicle_id uuid NOT NULL,
  client_id uuid,                                -- null for the company's own deliveries
  route text NOT NULL CHECK (btrim(route) <> ''),
  trip_date date NOT NULL,
  price numeric(20, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),   -- what the client is charged for the trip
  tax_rate numeric(7, 4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  note text,
  invoice_id uuid,
  cost_move_id uuid,
  crew_move_id uuid,
  created_by uuid NOT NULL,
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (status = 'draft' OR number IS NOT NULL),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, vehicle_id) REFERENCES vehicle (tenant_id, id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, cost_move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, crew_move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE trip_cost (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL,
  seq int NOT NULL,
  kind text NOT NULL CHECK (kind IN ('fuel', 'toll', 'other')),
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  paid_by text NOT NULL DEFAULT 'company' CHECK (paid_by IN ('company', 'client')),   -- client-paid costs are recorded but not our expense
  note text,
  UNIQUE (tenant_id, id),
  UNIQUE (trip_id, seq),
  FOREIGN KEY (tenant_id, trip_id) REFERENCES trip (tenant_id, id) ON DELETE CASCADE
);

-- Drivers and helpers are paid per trip (not a fixed salary).
CREATE TABLE trip_crew (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL,
  seq int NOT NULL,
  party_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('driver', 'helper')),
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  advance_deducted numeric(20, 2) NOT NULL DEFAULT 0 CHECK (advance_deducted >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (trip_id, seq),
  CHECK (advance_deducted <= amount),
  FOREIGN KEY (tenant_id, trip_id) REFERENCES trip (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id)
);

-- Cash given to crew ahead of trips; deducted from what they earn.
CREATE TABLE crew_advance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  party_id uuid NOT NULL,
  advance_date date NOT NULL,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  note text,
  move_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE FUNCTION trip_update_guard() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF OLD.status = 'done' THEN RAISE EXCEPTION 'a completed trip cannot be changed' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER trip_update_guard BEFORE UPDATE ON trip FOR EACH ROW EXECUTE FUNCTION trip_update_guard();
CREATE TRIGGER trip_delete_guard BEFORE DELETE ON trip FOR EACH ROW EXECUTE FUNCTION doc_delete_guard();
CREATE TRIGGER trip_cost_guard BEFORE INSERT OR UPDATE OR DELETE ON trip_cost FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('trip', 'trip_id');
CREATE TRIGGER trip_crew_guard BEFORE INSERT OR UPDATE OR DELETE ON trip_crew FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('trip', 'trip_id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vehicle', 'trip', 'trip_cost', 'trip_crew', 'crew_advance'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON crew_advance FROM meloo_app;
  END IF;
END $$;
