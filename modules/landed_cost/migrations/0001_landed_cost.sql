-- Letters of credit and landed costs (duty, freight, clearing, port charges) for imported goods.

CREATE TABLE lc (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  lc_no text NOT NULL CHECK (btrim(lc_no) <> ''),
  purchase_order_id uuid NOT NULL,
  bank_name text NOT NULL CHECK (btrim(bank_name) <> ''),
  opened_on date NOT NULL,
  lc_amount numeric(20, 2) NOT NULL CHECK (lc_amount > 0),
  margin_amount numeric(20, 2) NOT NULL DEFAULT 0 CHECK (margin_amount >= 0),    -- cash deposited with the bank
  charges_amount numeric(20, 2) NOT NULL DEFAULT 0 CHECK (charges_amount >= 0),  -- bank charges for opening the LC
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  note text,
  open_move_id uuid,
  settle_move_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, lc_no),
  CHECK (margin_amount <= lc_amount),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, purchase_order_id) REFERENCES purchase_order (tenant_id, id),
  FOREIGN KEY (tenant_id, open_move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, settle_move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- Once opened, an LC's figures are fixed; only settling it (and a note) may change.
CREATE FUNCTION lc_update_guard() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF OLD.status = 'settled' THEN RAISE EXCEPTION 'a settled LC cannot be changed' USING ERRCODE = '23514'; END IF;
  IF (to_jsonb(NEW) - ARRAY['status', 'settle_move_id', 'note']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'settle_move_id', 'note']) THEN
    RAISE EXCEPTION 'an opened LC cannot be changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER lc_update_guard BEFORE UPDATE ON lc FOR EACH ROW EXECUTE FUNCTION lc_update_guard();

CREATE TABLE landed_cost (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  number text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted')),
  cost_date date NOT NULL,
  description text,
  lc_id uuid,
  method text NOT NULL DEFAULT 'value' CHECK (method IN ('value', 'qty')),   -- spread by goods value or by quantity
  receipt_ids uuid[] NOT NULL DEFAULT '{}',
  tags jsonb NOT NULL DEFAULT '{}',
  total numeric(20, 2) NOT NULL DEFAULT 0,
  move_id uuid,
  created_by uuid NOT NULL,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (status = 'draft' OR (number IS NOT NULL AND move_id IS NOT NULL)),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, lc_id) REFERENCES lc (tenant_id, id),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE landed_cost_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  landed_cost_id uuid NOT NULL,
  seq int NOT NULL,
  kind text NOT NULL CHECK (kind IN ('duty', 'freight', 'clearing', 'port', 'lc_charges', 'other')),
  label text NOT NULL CHECK (btrim(label) <> ''),
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  UNIQUE (tenant_id, id),
  UNIQUE (landed_cost_id, seq),
  FOREIGN KEY (tenant_id, landed_cost_id) REFERENCES landed_cost (tenant_id, id) ON DELETE CASCADE
);

-- How the cost was spread: per received line, and how much went onto stock still on hand versus cost of goods already sold.
CREATE TABLE landed_cost_target (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  landed_cost_id uuid NOT NULL,
  receipt_line_id uuid NOT NULL,
  allocated numeric(20, 2) NOT NULL,
  to_stock numeric(20, 2) NOT NULL,
  to_cogs numeric(20, 2) NOT NULL,
  UNIQUE (tenant_id, id),
  CHECK (to_stock + to_cogs = allocated),
  FOREIGN KEY (tenant_id, landed_cost_id) REFERENCES landed_cost (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, receipt_line_id) REFERENCES receipt_line (tenant_id, id)
);

CREATE FUNCTION landed_cost_update_guard() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF OLD.status = 'posted' THEN RAISE EXCEPTION 'a posted landed cost cannot be changed' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER landed_cost_update_guard BEFORE UPDATE ON landed_cost FOR EACH ROW EXECUTE FUNCTION landed_cost_update_guard();
CREATE TRIGGER landed_cost_delete_guard BEFORE DELETE ON landed_cost FOR EACH ROW EXECUTE FUNCTION doc_delete_guard();
CREATE TRIGGER landed_cost_line_guard BEFORE INSERT OR UPDATE OR DELETE ON landed_cost_line FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('landed_cost', 'landed_cost_id');
CREATE TRIGGER landed_cost_target_guard BEFORE INSERT OR UPDATE OR DELETE ON landed_cost_target FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('landed_cost', 'landed_cost_id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['lc', 'landed_cost', 'landed_cost_line', 'landed_cost_target'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
