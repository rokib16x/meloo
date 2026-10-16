-- Expense claims: money an employee spent for the company and is paid back.
CREATE TABLE expense_category (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE expense (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  employee_id uuid NOT NULL,
  -- The employee's sign-in account, for "my expenses".
  user_id uuid NOT NULL,
  -- Who decides: the employee's manager's account when there is one; otherwise anyone in the expenses officer group.
  approver_id uuid,
  category_id uuid NOT NULL,
  description text NOT NULL CHECK (btrim(description) <> ''),
  expense_date date NOT NULL,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'submitted', 'approved', 'refused', 'paid')),
  submitted_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  paid_on date,
  paid_by uuid,
  -- Ledger entries made by the accounting glue when it is installed.
  move_id uuid,
  payment_move_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, approver_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES expense_category (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, paid_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX expense_user_idx ON expense (tenant_id, user_id, expense_date DESC);
CREATE INDEX expense_open_idx ON expense (tenant_id, state, approver_id) WHERE state IN ('submitted', 'approved');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['expense_category', 'expense'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
