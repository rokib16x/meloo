-- One royalty invoice per franchisee and period, so running the month twice can't bill twice.
CREATE TABLE chain_royalty_run (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  franchisee_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  invoice_id uuid NOT NULL,
  fees numeric(20, 2) NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, franchisee_id, period_start, period_end),
  CHECK (period_end >= period_start),
  FOREIGN KEY (tenant_id, franchisee_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
ALTER TABLE chain_royalty_run ENABLE ROW LEVEL SECURITY;
ALTER TABLE chain_royalty_run FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON chain_royalty_run USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON chain_royalty_run FROM meloo_app;
  END IF;
END $$;
