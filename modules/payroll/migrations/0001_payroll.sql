-- Payroll: salary contracts, pay components (allowances and deductions), monthly pay runs with a payslip per person.
-- Money is numeric and added up in SQL. A confirmed run and its payslips are frozen.
CREATE TABLE pay_component (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  kind text NOT NULL CHECK (kind IN ('earning', 'deduction')),
  -- fixed: a money amount per month. percent: a share of the basic salary.
  calc text NOT NULL DEFAULT 'fixed' CHECK (calc IN ('fixed', 'percent')),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);

CREATE TABLE pay_contract (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  basic numeric(20, 2) NOT NULL CHECK (basic > 0),
  start_date date NOT NULL,
  end_date date,
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (end_date IS NULL OR end_date >= start_date),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX pay_contract_employee ON pay_contract (tenant_id, employee_id, start_date);

CREATE TABLE pay_contract_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  contract_id uuid NOT NULL,
  component_id uuid NOT NULL,
  -- An amount for fixed components, a percentage of the basic for percent ones.
  value numeric(20, 4) NOT NULL CHECK (value >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (contract_id, component_id),
  FOREIGN KEY (tenant_id, contract_id) REFERENCES pay_contract (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, component_id) REFERENCES pay_component (tenant_id, id)
);

CREATE TABLE pay_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text,
  -- First day of the month paid for.
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'paid')),
  confirmed_at timestamptz,
  paid_at timestamptz,
  move_id uuid,
  payment_move_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, month),
  CHECK (status = 'draft' OR number IS NOT NULL),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE TRIGGER pay_run_delete_guard BEFORE DELETE ON pay_run FOR EACH ROW EXECUTE FUNCTION doc_delete_guard();

CREATE TABLE pay_slip (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  run_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  -- The employee's sign-in account, for "my payslips".
  user_id uuid,
  contract_id uuid NOT NULL,
  -- Copied from the run, so a person can be shown only payslips that have been confirmed.
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'paid')),
  basic numeric(20, 2) NOT NULL,
  earnings numeric(20, 2) NOT NULL DEFAULT 0,
  unpaid_days numeric(6, 2) NOT NULL DEFAULT 0,
  unpaid_deduction numeric(20, 2) NOT NULL DEFAULT 0,
  -- What the company pays for the month before deductions: basic and earnings, less unpaid leave.
  gross numeric(20, 2) NOT NULL,
  deductions numeric(20, 2) NOT NULL DEFAULT 0,
  net numeric(20, 2) NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (run_id, employee_id),
  CHECK (gross = basic + earnings - unpaid_deduction),
  CHECK (net = gross - deductions),
  FOREIGN KEY (tenant_id, run_id) REFERENCES pay_run (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id),
  FOREIGN KEY (tenant_id, contract_id) REFERENCES pay_contract (tenant_id, id)
);
-- Once the run is confirmed, payslips can only have their status follow the run.
CREATE TRIGGER pay_slip_guard BEFORE INSERT OR UPDATE OR DELETE ON pay_slip FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('pay_run', 'run_id', 'status');

CREATE TABLE pay_slip_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  slip_id uuid NOT NULL,
  seq int NOT NULL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('earning', 'deduction')),
  amount numeric(20, 2) NOT NULL CHECK (amount >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (slip_id, seq),
  FOREIGN KEY (tenant_id, slip_id) REFERENCES pay_slip (tenant_id, id) ON DELETE CASCADE
);
CREATE TRIGGER pay_slip_line_guard BEFORE INSERT OR UPDATE OR DELETE ON pay_slip_line FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('pay_slip', 'slip_id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pay_component', 'pay_contract', 'pay_contract_line', 'pay_run', 'pay_slip', 'pay_slip_line'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
