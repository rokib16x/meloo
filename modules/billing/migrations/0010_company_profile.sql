-- The company's own details as they appear on tax documents: legal name, BIN, address. One row per company.
CREATE TABLE billing_company (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  legal_name text CHECK (legal_name IS NULL OR length(legal_name) <= 160),
  -- Business Identification Number: 13 digits (older registrations have 9).
  bin text CHECK (bin IS NULL OR bin ~ '^([0-9]{9}|[0-9]{13})$'),
  address text CHECK (address IS NULL OR length(address) <= 300),
  phone text CHECK (phone IS NULL OR length(phone) <= 40),
  email text CHECK (email IS NULL OR length(email) <= 200),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE billing_company ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_company FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON billing_company USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
