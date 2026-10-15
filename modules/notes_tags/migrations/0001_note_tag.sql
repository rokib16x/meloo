CREATE TABLE note_tag (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  note_id uuid NOT NULL REFERENCES note(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES app_user(id),
  tag text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE note_tag ENABLE ROW LEVEL SECURITY;
ALTER TABLE note_tag FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON note_tag USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
