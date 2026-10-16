-- Accrual plans: a kind of leave that grows by some days each month for everyone who has been employed long enough.
CREATE TABLE hr_accrual_plan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  type_id uuid NOT NULL,
  days_per_month numeric(5, 2) NOT NULL CHECK (days_per_month > 0 AND days_per_month <= 31),
  -- People start earning after this many full months of service.
  after_months integer NOT NULL DEFAULT 0 CHECK (after_months BETWEEN 0 AND 120),
  -- The first month that earns anything (the first day of it).
  starts_on date NOT NULL CHECK (extract(day FROM starts_on) = 1),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  FOREIGN KEY (tenant_id, type_id) REFERENCES hr_leave_type (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- One row per plan, person and month: the key keeps a month from being credited twice.
CREATE TABLE hr_accrual_run (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  allocation_id uuid NOT NULL,
  PRIMARY KEY (plan_id, employee_id, month),
  UNIQUE (tenant_id, allocation_id),
  FOREIGN KEY (tenant_id, plan_id) REFERENCES hr_accrual_plan (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id),
  FOREIGN KEY (tenant_id, allocation_id) REFERENCES hr_allocation (tenant_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hr_accrual_plan', 'hr_accrual_run'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
