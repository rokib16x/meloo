-- Period-end revaluation of what customers owe and suppliers are owed in a foreign currency, at the closing rate.
CREATE TABLE fx_revaluation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  as_of date NOT NULL,
  move_id uuid,
  reversal_id uuid,
  net_effect numeric(20, 2) NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, as_of),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, reversal_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
ALTER TABLE fx_revaluation ENABLE ROW LEVEL SECURITY;
ALTER TABLE fx_revaluation FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fx_revaluation USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
