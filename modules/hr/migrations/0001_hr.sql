-- People: departments, jobs, employees, and time off (types, allocations, company holidays, requests).
CREATE TABLE hr_setting (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  -- Days that are not working days, as Postgres numbers them (0 Sunday ... 6 Saturday). Friday and Saturday by default.
  weekend smallint[] NOT NULL DEFAULT '{5,6}'
);

CREATE TABLE hr_department (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE hr_job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  department_id uuid,
  description text,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES hr_department (tenant_id, id)
);

CREATE TABLE hr_employee (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  -- The sign-in account of this person, if they have one.
  user_id uuid,
  job_id uuid,
  department_id uuid,
  manager_id uuid,
  work_email text,
  work_phone text,
  hire_date date,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'left')),
  left_on date,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  UNIQUE (tenant_id, user_id),
  CHECK (manager_id IS NULL OR manager_id <> id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, job_id) REFERENCES hr_job (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES hr_department (tenant_id, id),
  FOREIGN KEY (tenant_id, manager_id) REFERENCES hr_employee (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- What only the person and HR may see. `user_id` repeats the employee's account so a record rule can say "your own".
CREATE TABLE hr_employee_private (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL UNIQUE,
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id uuid,
  birthday date,
  private_email text,
  private_phone text,
  address text,
  national_id text,
  bank_account text,
  emergency_name text,
  emergency_phone text,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, employee_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE hr_leave_type (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  paid boolean NOT NULL DEFAULT true,
  needs_approval boolean NOT NULL DEFAULT true,
  -- A type with an allocation (annual leave) can only be taken up to what was allocated.
  needs_allocation boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE hr_allocation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  user_id uuid,
  type_id uuid NOT NULL,
  days numeric(6, 2) NOT NULL CHECK (days > 0),
  valid_from date NOT NULL,
  valid_to date,
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (valid_to IS NULL OR valid_to >= valid_from),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id),
  FOREIGN KEY (tenant_id, type_id) REFERENCES hr_leave_type (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE hr_holiday (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  day date NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE (tenant_id, day),
  UNIQUE (tenant_id, id)
);

CREATE TABLE hr_leave (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  employee_id uuid NOT NULL,
  -- The employee's sign-in account, for "my requests".
  user_id uuid,
  -- Who should decide: the employee's manager's account, when there is one.
  approver_id uuid,
  type_id uuid NOT NULL,
  date_from date NOT NULL,
  date_to date NOT NULL,
  half_day boolean NOT NULL DEFAULT false,
  days numeric(6, 2) NOT NULL CHECK (days > 0),
  reason text,
  state text NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'approved', 'refused', 'cancelled')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (date_to >= date_from),
  CHECK (NOT half_day OR date_from = date_to),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id),
  FOREIGN KEY (tenant_id, type_id) REFERENCES hr_leave_type (tenant_id, id),
  FOREIGN KEY (tenant_id, approver_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX hr_leave_employee_idx ON hr_leave (tenant_id, employee_id, date_from);
CREATE INDEX hr_leave_open_idx ON hr_leave (tenant_id, approver_id) WHERE state = 'requested';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hr_setting', 'hr_department', 'hr_job', 'hr_employee', 'hr_employee_private', 'hr_leave_type', 'hr_allocation', 'hr_holiday', 'hr_leave'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
