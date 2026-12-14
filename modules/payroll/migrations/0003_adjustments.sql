-- Payslip adjustments: an amount added to or taken from someone's payslips, once or every month from a start month, optionally up to a total
-- (a loan repaid in instalments, an advance, a bonus). Payslips are worked out with them; what is paid is counted from confirmed and paid slips.
-- Payslip lines also keep how they were worked out (quantity, rate, base) so the payslip can show the computation.
CREATE TABLE pay_adjustment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  kind text NOT NULL CHECK (kind IN ('earning', 'deduction')),
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  start_month date NOT NULL CHECK (extract(day FROM start_month) = 1),
  recurring boolean NOT NULL DEFAULT false,
  total numeric(20, 2) CHECK (total IS NULL OR (recurring AND total >= amount)),
  state text NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'done')),
  note text CHECK (note IS NULL OR length(note) <= 500),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX pay_adjustment_employee ON pay_adjustment (tenant_id, employee_id, state);
ALTER TABLE pay_adjustment ENABLE ROW LEVEL SECURITY;
ALTER TABLE pay_adjustment FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pay_adjustment USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

ALTER TABLE pay_slip_line ADD COLUMN adjustment_id uuid;
ALTER TABLE pay_slip_line ADD CONSTRAINT pay_slip_line_adjustment FOREIGN KEY (tenant_id, adjustment_id) REFERENCES pay_adjustment (tenant_id, id) ON DELETE SET NULL (adjustment_id);
CREATE INDEX pay_slip_line_adjustment ON pay_slip_line (tenant_id, adjustment_id) WHERE adjustment_id IS NOT NULL;
ALTER TABLE pay_slip_line ADD COLUMN quantity numeric(10, 2);
ALTER TABLE pay_slip_line ADD COLUMN rate numeric(10, 4);
ALTER TABLE pay_slip_line ADD COLUMN base numeric(20, 2);
