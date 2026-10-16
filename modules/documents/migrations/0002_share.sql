-- Links that let someone without an account download a document's current file, until they expire, run out of downloads or are switched off.
CREATE TABLE doc_share (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  max_downloads integer CHECK (max_downloads IS NULL OR max_downloads > 0),
  downloads integer NOT NULL DEFAULT 0,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  last_download_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, document_id) REFERENCES doc_document (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX doc_share_document ON doc_share (tenant_id, document_id);
ALTER TABLE doc_share ENABLE ROW LEVEL SECURITY;
ALTER TABLE doc_share FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON doc_share USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
