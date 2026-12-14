-- Distribution models: rules that tag ledger lines automatically. "Everything booked to Rent is split 60/40 between
-- Trading and Cold storage", "everything from Frost Imports goes to Cold storage". A model names a tag category, an
-- account and/or a customer or supplier, and how to share the line; it fills a line's tag for that category only when
-- the line has none, on income and expense lines, when the line is written. The most specific match wins (account and
-- partner, then account, then partner).
CREATE TABLE analytic_model (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  dimension_id uuid NOT NULL,
  account_id uuid,
  party_id uuid,
  -- [{"valueId": uuid, "share": "60"}...], shares adding up to 100 (checked by the service).
  distribution jsonb NOT NULL CHECK (jsonb_typeof(distribution) = 'array' AND jsonb_array_length(distribution) BETWEEN 1 AND 20),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (account_id IS NOT NULL OR party_id IS NOT NULL),
  FOREIGN KEY (tenant_id, dimension_id) REFERENCES analytic_dimension (tenant_id, id),
  FOREIGN KEY (tenant_id, account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
-- One active model per category and match.
CREATE UNIQUE INDEX analytic_model_match ON analytic_model (tenant_id, dimension_id, COALESCE(account_id, '00000000-0000-0000-0000-000000000000'), COALESCE(party_id, '00000000-0000-0000-0000-000000000000')) WHERE is_active;
ALTER TABLE analytic_model ENABLE ROW LEVEL SECURITY;
ALTER TABLE analytic_model FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON analytic_model USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
