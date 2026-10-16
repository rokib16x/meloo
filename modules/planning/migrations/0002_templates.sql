-- Shift templates: a named pattern (a role and a start and end time) that is applied to a person over a range of days.
CREATE TABLE plan_template (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 60),
  role_id uuid,
  start_time time NOT NULL,
  -- An end at or before the start means the shift finishes the next day (a night shift).
  end_time time NOT NULL,
  note text CHECK (note IS NULL OR length(note) <= 300),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  CHECK (start_time <> end_time),
  FOREIGN KEY (tenant_id, role_id) REFERENCES plan_role (tenant_id, id)
);
ALTER TABLE plan_template ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_template FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON plan_template USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
