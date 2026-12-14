-- Lists HR keeps for the employee form: where people work, what kind of employee they are, and why they left.
CREATE TABLE hr_work_location (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  kind text NOT NULL DEFAULT 'office' CHECK (kind IN ('office', 'home', 'other')),
  address text,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);
CREATE TABLE hr_employee_type (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);
CREATE TABLE hr_departure_reason (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

ALTER TABLE hr_employee DROP COLUMN work_location;
ALTER TABLE hr_employee
  ADD COLUMN work_location_id uuid,
  ADD COLUMN type_id uuid,
  ADD COLUMN departure_reason_id uuid,
  ADD COLUMN departure_note text CHECK (departure_note IS NULL OR length(departure_note) <= 500),
  ADD FOREIGN KEY (tenant_id, work_location_id) REFERENCES hr_work_location (tenant_id, id) ON DELETE SET NULL (work_location_id),
  ADD FOREIGN KEY (tenant_id, type_id) REFERENCES hr_employee_type (tenant_id, id) ON DELETE SET NULL (type_id),
  ADD FOREIGN KEY (tenant_id, departure_reason_id) REFERENCES hr_departure_reason (tenant_id, id) ON DELETE SET NULL (departure_reason_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hr_work_location', 'hr_employee_type', 'hr_departure_reason'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
