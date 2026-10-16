-- Attendance: who was at work and for how long. One row per stretch between checking in and checking out.
ALTER TABLE hr_setting ADD COLUMN work_hours numeric(4, 2) NOT NULL DEFAULT 8 CHECK (work_hours > 0 AND work_hours <= 24);

CREATE TABLE hr_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  -- The employee's sign-in account, for "my attendance".
  user_id uuid,
  check_in timestamptz NOT NULL,
  -- Empty while the person is still at work.
  check_out timestamptz,
  source text NOT NULL DEFAULT 'self' CHECK (source IN ('self', 'manual')),
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (check_out IS NULL OR check_out > check_in),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
-- Nobody can be at work twice at once.
CREATE UNIQUE INDEX hr_attendance_one_open ON hr_attendance (tenant_id, employee_id) WHERE check_out IS NULL;
CREATE INDEX hr_attendance_day ON hr_attendance (tenant_id, employee_id, check_in);
ALTER TABLE hr_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_attendance FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON hr_attendance USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
