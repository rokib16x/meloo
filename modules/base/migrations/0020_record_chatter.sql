-- Notes and scheduled activities on any record (the conversation panel next to a document).
-- A note is written once and never changed. An activity is a to-do with a due date that is ticked off when done.
CREATE TABLE record_note (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  entity text NOT NULL,
  record_id uuid NOT NULL,
  body text NOT NULL CHECK (btrim(body) <> '' AND length(body) <= 5000),
  author_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, author_id) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX record_note_idx ON record_note (tenant_id, entity, record_id, created_at DESC);

CREATE TABLE record_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  entity text NOT NULL,
  record_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'todo' CHECK (kind IN ('todo', 'call', 'email', 'meeting', 'upload')),
  summary text NOT NULL CHECK (btrim(summary) <> '' AND length(summary) <= 300),
  due_on date NOT NULL,
  assignee_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  done_at timestamptz,
  done_by uuid,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, assignee_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, done_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX record_activity_idx ON record_activity (tenant_id, entity, record_id) WHERE done_at IS NULL;
CREATE INDEX record_activity_mine_idx ON record_activity (tenant_id, assignee_id, due_on) WHERE done_at IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['record_note', 'record_activity'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
-- Notes are permanent: the app can add them but not change or remove them.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON record_note FROM meloo_app;
  END IF;
END $$;
