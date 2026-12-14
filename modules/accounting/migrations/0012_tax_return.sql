-- VAT returns: closing a period moves the balance of the VAT charged and VAT paid accounts into one settlement account,
-- so what is owed to (or reclaimable from) the tax office for the period is one figure. The return keeps the figures it
-- was filed with; the closing entry is an ordinary posted entry and is as immutable as any other.
CREATE TABLE tax_return (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  period_from date NOT NULL,
  period_to date NOT NULL CHECK (period_to >= period_from),
  output_vat numeric(20, 2) NOT NULL,
  input_vat numeric(20, 2) NOT NULL,
  net numeric(20, 2) NOT NULL,
  move_id uuid NOT NULL,
  created_by uuid REFERENCES app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, period_to),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id)
);
ALTER TABLE tax_return ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_return FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON tax_return USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
-- A filed return is history: the app can add returns, never change or remove them.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON tax_return FROM meloo_app;
  END IF;
END $$;
