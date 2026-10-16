-- To-do: each person's own list of things to do. Nobody else sees it.
CREATE TABLE todo_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 200),
  note text CHECK (note IS NULL OR length(note) <= 2000),
  due_date date,
  priority smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 2),
  done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, owner_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX todo_item_owner ON todo_item (tenant_id, owner_id, done_at, due_date);

ALTER TABLE todo_item ENABLE ROW LEVEL SECURITY;
ALTER TABLE todo_item FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON todo_item USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
