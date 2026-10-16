-- A running timer: one per person. Stopping it turns the elapsed time into a timesheet line.
CREATE TABLE timesheet_timer (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  project_id uuid NOT NULL,
  task_id uuid,
  description text,
  started_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, project_id) REFERENCES project (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, task_id) REFERENCES project_task (tenant_id, id) ON DELETE CASCADE
);

ALTER TABLE timesheet_timer ENABLE ROW LEVEL SECURITY;
ALTER TABLE timesheet_timer FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON timesheet_timer USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
