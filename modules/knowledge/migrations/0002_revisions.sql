-- The earlier versions of an article: each time the title or text is changed, the version being replaced is kept.
CREATE TABLE kb_revision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  article_id uuid NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  -- When this version was written, and who replaced it with the next one.
  saved_at timestamptz NOT NULL,
  replaced_by uuid NOT NULL,
  replaced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, article_id) REFERENCES kb_article (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, replaced_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX kb_revision_article ON kb_revision (tenant_id, article_id, replaced_at DESC);
ALTER TABLE kb_revision ENABLE ROW LEVEL SECURITY;
ALTER TABLE kb_revision FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON kb_revision USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
