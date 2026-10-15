-- Interior projects: quotations with phases, the project that follows, site costs, and payment installments.
CREATE TABLE int_project (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  number text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  client_id uuid NOT NULL,
  site_address text,
  status text NOT NULL DEFAULT 'lead' CHECK (status IN ('lead', 'quoted', 'active', 'handover', 'closed', 'cancelled')),
  manager_id uuid,
  start_on date,
  target_end_on date,
  -- Every cost and every invoice of the project carries this tag, so project profit is a ledger query.
  tag_value_id uuid NOT NULL,
  -- What the client has agreed to pay: the accepted quotation plus accepted variations (before tax / tax).
  contract_subtotal numeric(20, 2) NOT NULL DEFAULT 0,
  contract_tax numeric(20, 2) NOT NULL DEFAULT 0,
  accepted_quote_id uuid,
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, tag_value_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, manager_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, tag_value_id) REFERENCES analytic_value (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id),
  CHECK (start_on IS NULL OR target_end_on IS NULL OR start_on <= target_end_on)
);
CREATE INDEX int_project_status_idx ON int_project (tenant_id, status);

CREATE TABLE int_quote (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  number text NOT NULL,
  version int NOT NULL CHECK (version >= 1),
  kind text NOT NULL DEFAULT 'original' CHECK (kind IN ('original', 'variation')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'accepted', 'rejected', 'superseded')),
  valid_until date,
  discount_pct numeric(7, 4) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  tax_rate numeric(7, 4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  note text,
  gross numeric(20, 2) NOT NULL DEFAULT 0,
  subtotal numeric(20, 2) NOT NULL DEFAULT 0,
  tax_total numeric(20, 2) NOT NULL DEFAULT 0,
  total numeric(20, 2) NOT NULL DEFAULT 0,
  est_cost numeric(20, 2) NOT NULL DEFAULT 0,
  sent_at timestamptz,
  accepted_at timestamptz,
  accepted_by uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  UNIQUE (project_id, version),
  FOREIGN KEY (tenant_id, project_id) REFERENCES int_project (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, accepted_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
-- One accepted original quotation per project.
CREATE UNIQUE INDEX int_quote_one_accepted_original ON int_quote (tenant_id, project_id) WHERE status = 'accepted' AND kind = 'original';
ALTER TABLE int_project ADD FOREIGN KEY (tenant_id, accepted_quote_id) REFERENCES int_quote (tenant_id, id);

CREATE TABLE int_quote_phase (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  quote_id uuid NOT NULL,
  seq int NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  days int CHECK (days IS NULL OR days > 0),
  UNIQUE (tenant_id, id),
  UNIQUE (quote_id, seq),
  FOREIGN KEY (tenant_id, quote_id) REFERENCES int_quote (tenant_id, id)
);
CREATE TABLE int_quote_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  quote_id uuid NOT NULL,
  phase_id uuid NOT NULL,
  seq int NOT NULL,
  description text NOT NULL CHECK (btrim(description) <> ''),
  unit text NOT NULL DEFAULT 'lot',
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  unit_price numeric(20, 4) NOT NULL CHECK (unit_price >= 0),
  -- What it should cost us: the estimate that becomes the phase's budget.
  unit_cost numeric(20, 4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  line_total numeric(20, 2) GENERATED ALWAYS AS (round(qty * unit_price, 2)) STORED,
  cost_total numeric(20, 2) GENERATED ALWAYS AS (round(qty * unit_cost, 2)) STORED,
  UNIQUE (tenant_id, id),
  UNIQUE (quote_id, phase_id, seq),
  FOREIGN KEY (tenant_id, quote_id) REFERENCES int_quote (tenant_id, id),
  FOREIGN KEY (tenant_id, phase_id) REFERENCES int_quote_phase (tenant_id, id)
);
CREATE TRIGGER int_quote_phase_guard BEFORE INSERT OR UPDATE OR DELETE ON int_quote_phase FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('int_quote', 'quote_id');
CREATE TRIGGER int_quote_line_guard BEFORE INSERT OR UPDATE OR DELETE ON int_quote_line FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('int_quote', 'quote_id', 'line_total', 'cost_total');

-- The project's phases, made from the accepted quotation (and from each accepted variation).
CREATE TABLE int_phase (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  quote_id uuid NOT NULL,
  seq int NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'done')),
  progress_pct int NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  planned_days int,
  planned_start date,
  planned_end date,
  done_on date,
  -- What the client pays for this phase (after the quotation's discount) and what we expect it to cost.
  contract_value numeric(20, 2) NOT NULL DEFAULT 0,
  budget_cost numeric(20, 2) NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, id),
  UNIQUE (project_id, seq),
  FOREIGN KEY (tenant_id, project_id) REFERENCES int_project (tenant_id, id),
  FOREIGN KEY (tenant_id, quote_id) REFERENCES int_quote (tenant_id, id),
  CHECK ((status = 'done') = (done_on IS NOT NULL))
);

-- Payment installments the client agreed to, from the accepted quotation: amounts are before tax.
CREATE TABLE int_installment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  quote_id uuid NOT NULL,
  seq int NOT NULL,
  label text NOT NULL CHECK (btrim(label) <> ''),
  -- acceptance: due at once. phase_done: due when that phase is finished. date: due on a day. handover: due when the project reaches handover.
  trigger text NOT NULL CHECK (trigger IN ('acceptance', 'phase_done', 'date', 'handover')),
  phase_id uuid,
  due_on date,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'invoiced', 'cancelled')),
  UNIQUE (tenant_id, id),
  UNIQUE (project_id, seq),
  FOREIGN KEY (tenant_id, project_id) REFERENCES int_project (tenant_id, id),
  FOREIGN KEY (tenant_id, quote_id) REFERENCES int_quote (tenant_id, id),
  FOREIGN KEY (tenant_id, phase_id) REFERENCES int_phase (tenant_id, id),
  CHECK ((trigger = 'phase_done') = (phase_id IS NOT NULL)),
  CHECK ((trigger = 'date') = (due_on IS NOT NULL))
);

-- Money spent on site, booked to the ledger with the project's tag the moment it is entered.
CREATE TABLE int_cost (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  phase_id uuid,
  outlet_id uuid NOT NULL,
  cost_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('material', 'labour', 'subcontract', 'other')),
  description text NOT NULL CHECK (btrim(description) <> ''),
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  party_id uuid,
  paid_via text NOT NULL CHECK (paid_via IN ('cash', 'bank')),
  move_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz,
  reversal_move_id uuid,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES int_project (tenant_id, id),
  FOREIGN KEY (tenant_id, phase_id) REFERENCES int_phase (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, reversal_move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id),
  CHECK ((reversed_at IS NULL) = (reversal_move_id IS NULL))
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['int_project', 'int_quote', 'int_quote_phase', 'int_quote_line', 'int_phase', 'int_installment', 'int_cost'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    -- Costs are in the ledger: they are never edited or deleted, only reversed.
    REVOKE DELETE, TRUNCATE ON int_cost, int_project, int_phase, int_installment FROM meloo_app;
    REVOKE UPDATE ON int_cost FROM meloo_app;
    GRANT UPDATE (reversed_at, reversal_move_id) ON int_cost TO meloo_app;
  END IF;
END $$;
