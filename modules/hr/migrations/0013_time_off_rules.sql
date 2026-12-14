-- Time off, closer to how companies run it:
--  * each kind of leave says who approves: nobody, the time-off approver, HR, or both in turn (a second approval step);
--  * whether a supporting document is expected, whether the balance may go below zero and how far,
--    whether calendar days count instead of working days, and a colour for calendars;
--  * a half day says morning or afternoon;
--  * mandatory days: days nobody (or nobody in some departments) may take off.
ALTER TABLE hr_leave_type
  ADD COLUMN approval text NOT NULL DEFAULT 'manager' CHECK (approval IN ('none', 'manager', 'hr', 'both')),
  ADD COLUMN needs_document boolean NOT NULL DEFAULT false,
  ADD COLUMN allow_negative boolean NOT NULL DEFAULT false,
  ADD COLUMN max_negative numeric(6, 2) NOT NULL DEFAULT 0 CHECK (max_negative >= 0),
  ADD COLUMN count_calendar_days boolean NOT NULL DEFAULT false,
  ADD COLUMN color smallint NOT NULL DEFAULT 0 CHECK (color >= 0 AND color <= 9);
UPDATE hr_leave_type SET approval = CASE WHEN needs_approval THEN 'manager' ELSE 'none' END;

ALTER TABLE hr_leave DROP CONSTRAINT hr_leave_state_check;
ALTER TABLE hr_leave ADD CONSTRAINT hr_leave_state_check CHECK (state IN ('requested', 'second', 'approved', 'refused', 'cancelled'));
ALTER TABLE hr_leave
  ADD COLUMN half_day_period text CHECK (half_day_period IS NULL OR half_day_period IN ('am', 'pm')),
  ADD COLUMN first_approved_by uuid,
  ADD COLUMN first_approved_at timestamptz,
  ADD FOREIGN KEY (tenant_id, first_approved_by) REFERENCES app_user (tenant_id, id);

CREATE TABLE hr_mandatory_day (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  date_from date NOT NULL,
  date_to date NOT NULL,
  -- Empty means everyone; otherwise only people in this department (and the departments under it).
  department_id uuid,
  color smallint NOT NULL DEFAULT 1 CHECK (color >= 0 AND color <= 9),
  CHECK (date_to >= date_from),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES hr_department (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX hr_mandatory_day_dates ON hr_mandatory_day (tenant_id, date_from, date_to);
ALTER TABLE hr_mandatory_day ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_mandatory_day FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON hr_mandatory_day USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
