-- Onboarding and offboarding plans: a named list of steps that HR launches on one or more employees.
-- Launching plans each step as an activity on the employee's record, for the person the step names.
CREATE TABLE hr_plan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  kind text NOT NULL DEFAULT 'onboarding' CHECK (kind IN ('onboarding', 'offboarding', 'other')),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE hr_plan_step (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL,
  sequence int NOT NULL DEFAULT 10,
  summary text NOT NULL CHECK (btrim(summary) <> '' AND length(summary) <= 300),
  kind text NOT NULL DEFAULT 'todo' CHECK (kind IN ('todo', 'call', 'email', 'meeting', 'upload')),
  -- Who does it: the employee, their manager, the person who launches the plan, or one named user.
  responsible text NOT NULL DEFAULT 'launcher' CHECK (responsible IN ('employee', 'manager', 'launcher', 'user')),
  user_id uuid,
  due_days int NOT NULL DEFAULT 0 CHECK (due_days BETWEEN -365 AND 365),
  CHECK ((responsible = 'user') = (user_id IS NOT NULL)),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, plan_id) REFERENCES hr_plan (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX hr_plan_step_plan ON hr_plan_step (tenant_id, plan_id, sequence);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hr_plan', 'hr_plan_step'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
