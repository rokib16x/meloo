-- File attachments on any record. The bytes live outside the database (see MELOO_FILES_DIR); this table is the index.
CREATE TABLE file (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  -- What it is attached to: the entity name (for example "interior.project") and the record's id.
  entity text NOT NULL,
  record_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  mime text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  sha256 text NOT NULL,
  storage_key text NOT NULL,
  uploaded_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Removed from view at once; the bytes are deleted by a later clean-up.
  deleted_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, uploaded_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX file_record_idx ON file (tenant_id, entity, record_id) WHERE deleted_at IS NULL;
ALTER TABLE file ENABLE ROW LEVEL SECURITY;
ALTER TABLE file FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON file USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
