-- Recruitment: openings, applicants moving through stages, and hiring into People.
CREATE TABLE rec_stage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  seq int NOT NULL DEFAULT 10,
  -- An applicant moved into a hired stage is hired (the hire button does it with the employee record).
  is_hired boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE rec_opening (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  job_id uuid,
  department_id uuid,
  recruiter_id uuid,
  positions int NOT NULL DEFAULT 1 CHECK (positions > 0),
  description text,
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'closed')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, job_id) REFERENCES hr_job (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES hr_department (tenant_id, id),
  FOREIGN KEY (tenant_id, recruiter_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE rec_applicant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  opening_id uuid NOT NULL,
  stage_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  email text,
  phone text,
  source text,
  priority smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  expected_salary numeric(14, 2) CHECK (expected_salary IS NULL OR expected_salary >= 0),
  notes text,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'hired', 'refused')),
  refuse_reason text,
  employee_id uuid,
  applied_on date NOT NULL DEFAULT current_date,
  decided_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (state <> 'refused' OR btrim(COALESCE(refuse_reason, '')) <> ''),
  CHECK (state <> 'hired' OR employee_id IS NOT NULL),
  FOREIGN KEY (tenant_id, opening_id) REFERENCES rec_opening (tenant_id, id),
  FOREIGN KEY (tenant_id, stage_id) REFERENCES rec_stage (tenant_id, id),
  FOREIGN KEY (tenant_id, employee_id) REFERENCES hr_employee (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX rec_applicant_opening ON rec_applicant (tenant_id, opening_id, state);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rec_stage', 'rec_opening', 'rec_applicant'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
