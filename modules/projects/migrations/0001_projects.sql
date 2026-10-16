-- Projects, their tasks, and the hours people log against them.
CREATE TABLE project_stage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  seq int NOT NULL DEFAULT 10,
  -- A task that reaches a stage marked done counts as finished.
  is_done boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE project (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  customer_id uuid,
  manager_id uuid,
  description text,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'closed')),
  start_date date,
  end_date date,
  -- Hours on a billable project can be invoiced at the hourly rate.
  billable boolean NOT NULL DEFAULT false,
  hourly_rate numeric(20, 2) NOT NULL DEFAULT 0 CHECK (hourly_rate >= 0),
  allocated_hours numeric(10, 2) CHECK (allocated_hours >= 0),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, manager_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE project_task (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  number text NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> ''),
  description text,
  stage_id uuid NOT NULL,
  priority smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  assignee_id uuid,
  deadline date,
  planned_hours numeric(10, 2) CHECK (planned_hours >= 0),
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'cancelled')),
  parent_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, project_id) REFERENCES project (tenant_id, id),
  FOREIGN KEY (tenant_id, stage_id) REFERENCES project_stage (tenant_id, id),
  FOREIGN KEY (tenant_id, assignee_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, parent_id) REFERENCES project_task (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX project_task_project_idx ON project_task (tenant_id, project_id, stage_id);
CREATE INDEX project_task_assignee_idx ON project_task (tenant_id, assignee_id) WHERE state = 'open';

CREATE TABLE timesheet_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  task_id uuid,
  user_id uuid NOT NULL,
  work_date date NOT NULL,
  hours numeric(5, 2) NOT NULL CHECK (hours > 0 AND hours <= 24),
  description text,
  billable boolean NOT NULL DEFAULT true,
  -- The invoice these hours were billed on, once billed.
  invoice_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, project_id) REFERENCES project (tenant_id, id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES project_task (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX timesheet_user_idx ON timesheet_line (tenant_id, user_id, work_date);
CREATE INDEX timesheet_project_idx ON timesheet_line (tenant_id, project_id, work_date);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['project_stage', 'project', 'project_task', 'timesheet_line'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
