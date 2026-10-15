-- Inventory: locations, batches (lots), an append-only movement ledger, and balances derived from it.
-- Quantities are numeric(24,6) in the product's own unit; costs are numeric(20,6). No floating point anywhere.

CREATE TABLE location (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  -- internal: physical stock. supplier / customer / adjustment: virtual places the other side of a movement comes from or goes to.
  kind text NOT NULL CHECK (kind IN ('internal', 'supplier', 'customer', 'adjustment')),
  -- Set for stock that belongs to a client (cold storage rental). It never enters the company's own valuation.
  owner_party_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, outlet_id, name),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, owner_party_id) REFERENCES party (tenant_id, id),
  CHECK (kind = 'internal' OR owner_party_id IS NULL)
);

CREATE TABLE lot (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  code text NOT NULL CHECK (btrim(code) <> ''),
  -- Batches of client-owned stock belong to the client; the same batch code may exist for the company's own stock.
  owner_party_id uuid,
  expiry_date date,
  received_on date NOT NULL DEFAULT current_date,
  -- Cost of one unit of this batch (purchase price plus landed costs); used when the batch is issued.
  unit_cost numeric(20, 6) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, owner_party_id) REFERENCES party (tenant_id, id)
);
CREATE UNIQUE INDEX lot_code_unique ON lot (tenant_id, product_id, code, COALESCE(owner_party_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Every change in stock is one row here. Rows are never updated or deleted by the app; mistakes are corrected
-- with a reversing movement (reverses_move_id).
CREATE TABLE stock_move (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,                 -- the outlet that did this (for visibility)
  product_id uuid NOT NULL,
  lot_id uuid,
  from_location_id uuid NOT NULL,
  to_location_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  unit_cost numeric(20, 6) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  ref_type text,
  ref_id uuid,
  reverses_move_id uuid,
  note text,
  moved_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (from_location_id <> to_location_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, lot_id) REFERENCES lot (tenant_id, id),
  FOREIGN KEY (tenant_id, from_location_id) REFERENCES location (tenant_id, id),
  FOREIGN KEY (tenant_id, to_location_id) REFERENCES location (tenant_id, id),
  FOREIGN KEY (tenant_id, reverses_move_id) REFERENCES stock_move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE UNIQUE INDEX stock_move_reversed_once ON stock_move (reverses_move_id) WHERE reverses_move_id IS NOT NULL;
CREATE INDEX stock_move_product_idx ON stock_move (tenant_id, product_id, moved_at DESC);

-- What is where right now. Maintained only by the trigger below, never written by the app.
CREATE TABLE stock_balance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  product_id uuid NOT NULL,
  location_id uuid NOT NULL,
  lot_id uuid,
  lot_key uuid GENERATED ALWAYS AS (COALESCE(lot_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  qty numeric(24, 6) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, product_id, location_id, lot_key),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, location_id) REFERENCES location (tenant_id, id),
  FOREIGN KEY (tenant_id, lot_id) REFERENCES lot (tenant_id, id)
);

-- Value of the company's own stock per product (client-owned stock is excluded).
CREATE TABLE stock_value (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL DEFAULT 0,
  value numeric(24, 6) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, product_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

-- Apply one movement to balances and value. Runs with the owner's rights because the app role may not
-- write these tables; the movement row itself was already checked by row-level security.
CREATE FUNCTION stock_balance_add(p_tenant uuid, p_product uuid, p_lot uuid, p_location uuid, p_delta numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE loc record; new_qty numeric;
BEGIN
  SELECT outlet_id, kind INTO loc FROM location WHERE tenant_id = p_tenant AND id = p_location;
  INSERT INTO stock_balance (tenant_id, outlet_id, product_id, location_id, lot_id, qty)
  VALUES (p_tenant, loc.outlet_id, p_product, p_location, p_lot, p_delta)
  ON CONFLICT (tenant_id, product_id, location_id, lot_key)
  DO UPDATE SET qty = stock_balance.qty + EXCLUDED.qty, updated_at = now()
  RETURNING qty INTO new_qty;
  IF loc.kind = 'internal' AND new_qty < 0 THEN
    RAISE EXCEPTION 'insufficient stock' USING ERRCODE = '23514', DETAIL = 'location ' || p_location::text;
  END IF;
END
$$;

CREATE FUNCTION stock_move_apply() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE fl record; tl record;
BEGIN
  SELECT kind, owner_party_id INTO fl FROM location WHERE tenant_id = NEW.tenant_id AND id = NEW.from_location_id;
  SELECT kind, owner_party_id INTO tl FROM location WHERE tenant_id = NEW.tenant_id AND id = NEW.to_location_id;
  IF fl.kind = 'internal' AND tl.kind = 'internal' AND fl.owner_party_id IS DISTINCT FROM tl.owner_party_id THEN
    RAISE EXCEPTION 'stock cannot move between different owners' USING ERRCODE = '23514';
  END IF;

  PERFORM stock_balance_add(NEW.tenant_id, NEW.product_id, NEW.lot_id, NEW.from_location_id, -NEW.qty);
  PERFORM stock_balance_add(NEW.tenant_id, NEW.product_id, NEW.lot_id, NEW.to_location_id, NEW.qty);

  -- Valuation: only the company's own stock (internal, no owner), at the cost recorded on the movement.
  IF fl.kind = 'internal' AND fl.owner_party_id IS NULL THEN
    INSERT INTO stock_value (tenant_id, product_id, qty, value) VALUES (NEW.tenant_id, NEW.product_id, -NEW.qty, -NEW.qty * NEW.unit_cost)
    ON CONFLICT (tenant_id, product_id) DO UPDATE SET qty = stock_value.qty + EXCLUDED.qty, value = stock_value.value + EXCLUDED.value;
  END IF;
  IF tl.kind = 'internal' AND tl.owner_party_id IS NULL THEN
    INSERT INTO stock_value (tenant_id, product_id, qty, value) VALUES (NEW.tenant_id, NEW.product_id, NEW.qty, NEW.qty * NEW.unit_cost)
    ON CONFLICT (tenant_id, product_id) DO UPDATE SET qty = stock_value.qty + EXCLUDED.qty, value = stock_value.value + EXCLUDED.value;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER stock_move_apply AFTER INSERT ON stock_move FOR EACH ROW EXECUTE FUNCTION stock_move_apply();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['location', 'lot', 'stock_move', 'stock_balance', 'stock_value'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON stock_move FROM meloo_app;
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON stock_balance FROM meloo_app;
    REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON stock_value FROM meloo_app;
  END IF;
END $$;
