-- Automation rules: when a record of some kind is created or changed and matches the conditions, plan an activity or leave a note on it.
CREATE TABLE automation_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  entity text NOT NULL,
  trigger text NOT NULL CHECK (trigger IN ('created', 'updated')),
  -- [{field, op, value}] all of which must hold. ops: eq, ne, gt, lt, contains, set, empty, changed
  conditions jsonb NOT NULL DEFAULT '[]',
  action text NOT NULL CHECK (action IN ('activity', 'note')),
  kind text NOT NULL DEFAULT 'todo' CHECK (kind IN ('todo', 'call', 'email', 'meeting', 'upload')),
  summary text NOT NULL CHECK (btrim(summary) <> '' AND length(summary) <= 300),
  due_days integer NOT NULL DEFAULT 0 CHECK (due_days BETWEEN 0 AND 365),
  assignee_mode text NOT NULL DEFAULT 'actor' CHECK (assignee_mode IN ('actor', 'user', 'field')),
  assignee_user_id uuid,
  assignee_field text CHECK (assignee_field IS NULL OR assignee_field ~ '^[a-z][a-z0-9_]*$'),
  is_active boolean NOT NULL DEFAULT true,
  run_count integer NOT NULL DEFAULT 0,
  last_run_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, assignee_user_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id),
  CHECK (assignee_mode <> 'user' OR assignee_user_id IS NOT NULL),
  CHECK (assignee_mode <> 'field' OR assignee_field IS NOT NULL)
);
CREATE INDEX automation_rule_idx ON automation_rule (tenant_id, entity) WHERE is_active;
ALTER TABLE automation_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_rule FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON automation_rule USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
