-- Departments sit under other departments and have a colour; employees get a timezone, an HR contact and a badge number.
ALTER TABLE hr_department
  ADD COLUMN parent_id uuid,
  ADD COLUMN color smallint NOT NULL DEFAULT 0 CHECK (color >= 0 AND color <= 5),
  ADD CHECK (parent_id IS NULL OR parent_id <> id),
  ADD FOREIGN KEY (tenant_id, parent_id) REFERENCES hr_department (tenant_id, id) ON DELETE SET NULL (parent_id);

ALTER TABLE hr_employee
  ADD COLUMN timezone text CHECK (timezone IS NULL OR length(timezone) <= 60),
  ADD COLUMN hr_responsible_id uuid,
  ADD COLUMN badge_id text CHECK (badge_id IS NULL OR length(badge_id) <= 40),
  ADD FOREIGN KEY (tenant_id, hr_responsible_id) REFERENCES hr_employee (tenant_id, id) ON DELETE SET NULL (hr_responsible_id);
CREATE UNIQUE INDEX hr_employee_badge_unique ON hr_employee (tenant_id, badge_id) WHERE badge_id IS NOT NULL;
