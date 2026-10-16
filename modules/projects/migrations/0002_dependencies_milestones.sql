-- Task dependencies (a task cannot be finished while a task it waits for is open) and project milestones.
CREATE TABLE project_milestone (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  project_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  due_date date,
  -- Set when the people running the project say the milestone is met.
  reached_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (project_id, name),
  FOREIGN KEY (tenant_id, project_id) REFERENCES project (tenant_id, id)
);

ALTER TABLE project_task ADD COLUMN milestone_id uuid;
ALTER TABLE project_task ADD CONSTRAINT project_task_milestone_fk FOREIGN KEY (tenant_id, milestone_id) REFERENCES project_milestone (tenant_id, id);

CREATE TABLE project_task_dep (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  task_id uuid NOT NULL,
  blocked_by_id uuid NOT NULL,
  PRIMARY KEY (task_id, blocked_by_id),
  CHECK (task_id <> blocked_by_id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES project_task (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, blocked_by_id) REFERENCES project_task (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX project_task_dep_by ON project_task_dep (tenant_id, blocked_by_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['project_milestone', 'project_task_dep'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
