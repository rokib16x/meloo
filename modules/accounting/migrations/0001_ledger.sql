-- Accounting core: chart of accounts, journals, analytic tags, and a double-entry ledger.
-- Amounts are numeric(20,2). Posted entries are immutable; corrections are reversing entries.

CREATE TABLE account (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (btrim(code) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  type text NOT NULL CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense')),
  -- receivable and payable accounts must name the customer or supplier on every line.
  subtype text CHECK (subtype IN ('receivable', 'payable', 'bank', 'cash', 'tax', 'stock', 'fixed', 'other')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE journal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9]{2,8}$'),
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sales', 'purchase', 'bank', 'cash', 'general')),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

-- Analytic dimensions (business line, vehicle, cold room, project...) tag every ledger line,
-- so profit per van or per business line is a query over the same entries, never a second set of books.
CREATE TABLE analytic_dimension (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  name text NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, key)
);
CREATE TABLE analytic_value (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  dimension_id uuid NOT NULL,
  code text NOT NULL CHECK (btrim(code) <> ''),
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, dimension_id, id),
  UNIQUE (tenant_id, dimension_id, code),
  FOREIGN KEY (tenant_id, dimension_id) REFERENCES analytic_dimension (tenant_id, id)
);

-- Which account to use for what (receivable, payable, VAT...). One row per key.
CREATE TABLE account_setting (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  key text NOT NULL,
  account_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, key),
  FOREIGN KEY (tenant_id, account_id) REFERENCES account (tenant_id, id)
);

-- Entries dated on or before the lock date can no longer be posted.
CREATE TABLE accounting_lock (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  lock_date date NOT NULL
);

CREATE TABLE move (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  journal_id uuid NOT NULL,
  number text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted')),
  move_date date NOT NULL,
  ref text,
  narration text,
  source_type text,          -- e.g. 'invoice', 'payment', 'stock': what created this entry
  source_id uuid,
  reverses_move_id uuid,
  created_by uuid NOT NULL,
  posted_by uuid,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (status = 'draft' OR (number IS NOT NULL AND posted_at IS NOT NULL)),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, journal_id) REFERENCES journal (tenant_id, id),
  FOREIGN KEY (tenant_id, reverses_move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, posted_by) REFERENCES app_user (tenant_id, id)
);
CREATE UNIQUE INDEX move_reversed_once ON move (reverses_move_id) WHERE reverses_move_id IS NOT NULL;
CREATE INDEX move_date_idx ON move (tenant_id, move_date, id);
CREATE INDEX move_source_idx ON move (tenant_id, source_type, source_id);

CREATE TABLE move_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  move_id uuid NOT NULL,
  seq int NOT NULL,
  outlet_id uuid NOT NULL,
  account_id uuid NOT NULL,
  party_id uuid,
  description text,
  debit numeric(20, 2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(20, 2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  due_date date,
  UNIQUE (tenant_id, id),
  UNIQUE (move_id, seq),
  CHECK (debit = 0 OR credit = 0),
  CHECK (debit > 0 OR credit > 0),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id)
);
CREATE INDEX move_line_account_idx ON move_line (tenant_id, account_id);
CREATE INDEX move_line_party_idx ON move_line (tenant_id, party_id) WHERE party_id IS NOT NULL;

CREATE TABLE move_line_tag (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  line_id uuid NOT NULL,
  dimension_id uuid NOT NULL,
  value_id uuid NOT NULL,
  PRIMARY KEY (line_id, dimension_id),
  FOREIGN KEY (tenant_id, line_id) REFERENCES move_line (tenant_id, id) ON DELETE CASCADE,
  -- The value must belong to the dimension.
  FOREIGN KEY (tenant_id, dimension_id, value_id) REFERENCES analytic_value (tenant_id, dimension_id, id)
);
CREATE INDEX move_line_tag_value_idx ON move_line_tag (tenant_id, value_id);

-- ---- guards --------------------------------------------------------------------------------------------

CREATE FUNCTION move_insert_guard() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'entries are created as drafts and then posted' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER move_insert_guard BEFORE INSERT ON move FOR EACH ROW EXECUTE FUNCTION move_insert_guard();

-- Posting checks the entry; once posted it can never change.
CREATE FUNCTION move_update_guard() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE d numeric; c numeric; n int; lock_d date;
BEGIN
  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION 'a posted entry cannot be changed; reverse it instead' USING ERRCODE = '23514';
  END IF;
  IF NEW.status = 'posted' THEN
    SELECT COALESCE(sum(debit), 0), COALESCE(sum(credit), 0), count(*) INTO d, c, n FROM move_line WHERE move_id = NEW.id;
    IF n < 2 THEN RAISE EXCEPTION 'an entry needs at least two lines' USING ERRCODE = '23514'; END IF;
    IF d <> c THEN RAISE EXCEPTION 'entry is not balanced: debits % credits %', d, c USING ERRCODE = '23514'; END IF;
    SELECT lock_date INTO lock_d FROM accounting_lock WHERE tenant_id = NEW.tenant_id;
    IF lock_d IS NOT NULL AND NEW.move_date <= lock_d THEN
      RAISE EXCEPTION 'the period up to % is locked', lock_d USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM move_line l JOIN account a ON a.id = l.account_id
                WHERE l.move_id = NEW.id AND a.subtype IN ('receivable', 'payable') AND l.party_id IS NULL) THEN
      RAISE EXCEPTION 'receivable and payable lines need a customer or supplier' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM move_line l JOIN account a ON a.id = l.account_id WHERE l.move_id = NEW.id AND NOT a.is_active) THEN
      RAISE EXCEPTION 'an account on this entry is inactive' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER move_update_guard BEFORE UPDATE ON move FOR EACH ROW EXECUTE FUNCTION move_update_guard();
CREATE TRIGGER move_delete_guard BEFORE DELETE ON move FOR EACH ROW EXECUTE FUNCTION doc_delete_guard();
CREATE TRIGGER move_line_guard BEFORE INSERT OR UPDATE OR DELETE ON move_line FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('move', 'move_id');

CREATE FUNCTION move_tag_guard() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE st text; lid uuid;
BEGIN
  lid := CASE WHEN TG_OP = 'DELETE' THEN OLD.line_id ELSE NEW.line_id END;
  SELECT m.status INTO st FROM move_line l JOIN move m ON m.id = l.move_id WHERE l.id = lid;
  IF st IS NOT NULL AND st <> 'draft' THEN RAISE EXCEPTION 'document is not a draft; its lines cannot be changed' USING ERRCODE = '23514'; END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
CREATE TRIGGER move_line_tag_guard BEFORE INSERT OR UPDATE OR DELETE ON move_line_tag FOR EACH ROW EXECUTE FUNCTION move_tag_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['account', 'journal', 'analytic_dimension', 'analytic_value', 'account_setting', 'accounting_lock', 'move', 'move_line', 'move_line_tag'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
