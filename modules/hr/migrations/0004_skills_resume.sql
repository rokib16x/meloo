-- Skills (a list the company keeps, and a level from 1 to 5 per person) and a short resume (experience, education, certificates).
CREATE TABLE hr_skill (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 60),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);

CREATE TABLE hr_employee_skill (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  level smallint NOT NULL CHECK (level BETWEEN 1 AND 5),
  PRIMARY KEY (employee_id, skill_id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, skill_id) REFERENCES hr_skill (tenant_id, id)
);
CREATE INDEX hr_employee_skill_skill ON hr_employee_skill (tenant_id, skill_id, level DESC);

CREATE TABLE hr_resume_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('experience', 'education', 'certificate')),
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 160),
  organisation text CHECK (organisation IS NULL OR length(organisation) <= 160),
  date_from date,
  date_to date,
  description text CHECK (description IS NULL OR length(description) <= 1000),
  CHECK (date_to IS NULL OR date_from IS NULL OR date_to >= date_from),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX hr_resume_employee ON hr_resume_line (tenant_id, employee_id, kind, date_from DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hr_skill', 'hr_employee_skill', 'hr_resume_line'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
