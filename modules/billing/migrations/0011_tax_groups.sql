-- Tax groups: one named tax made of several taxes (a VAT plus a supplementary duty). The group's own rate is the effective rate, so lines,
-- fiscal positions and the VAT report keep working on a single rate; the members give the breakdown.
ALTER TABLE tax ADD COLUMN is_group boolean NOT NULL DEFAULT false;
ALTER TABLE tax ADD COLUMN compound boolean NOT NULL DEFAULT false;
CREATE TABLE tax_member (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  group_id uuid NOT NULL,
  member_id uuid NOT NULL,
  seq int NOT NULL,
  PRIMARY KEY (tenant_id, group_id, member_id),
  UNIQUE (tenant_id, group_id, seq),
  CHECK (group_id <> member_id),
  FOREIGN KEY (tenant_id, group_id) REFERENCES tax (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, member_id) REFERENCES tax (tenant_id, id)
);
ALTER TABLE tax_member ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_member FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tax_member USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
