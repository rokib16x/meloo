-- Gap-free document numbers (SO-00001, PO-00001, ...). The counter moves inside the same transaction as the
-- document, so a rolled-back document does not burn a number.
CREATE TABLE doc_sequence (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  key text NOT NULL,
  next_value bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, key)
);
ALTER TABLE doc_sequence ENABLE ROW LEVEL SECURITY;
ALTER TABLE doc_sequence FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON doc_sequence USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
