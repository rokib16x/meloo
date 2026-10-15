-- One row per closed financial year: the closing entry that moved the year's profit into retained earnings.
CREATE TABLE fiscal_close (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  year_end date NOT NULL,
  move_id uuid,
  profit numeric(20, 2) NOT NULL,
  closed_by uuid NOT NULL,
  closed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, year_end),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, closed_by) REFERENCES app_user (tenant_id, id)
);
ALTER TABLE fiscal_close ENABLE ROW LEVEL SECURITY;
ALTER TABLE fiscal_close FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON fiscal_close USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
