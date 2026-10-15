-- Which business-type bundles a company has set up, so setup is never run twice by accident.
CREATE TABLE applied_bundle (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  bundle text NOT NULL,
  with_demo boolean NOT NULL DEFAULT false,
  applied_by uuid,
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, bundle),
  FOREIGN KEY (tenant_id, applied_by) REFERENCES app_user (tenant_id, id)
);
ALTER TABLE applied_bundle ENABLE ROW LEVEL SECURITY;
ALTER TABLE applied_bundle FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON applied_bundle USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
