-- People and companies you deal with: customers, suppliers, or both.
CREATE TABLE party (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'company' CHECK (kind IN ('person', 'company')),
  name text NOT NULL CHECK (btrim(name) <> ''),
  legal_name text,
  email text,
  phone text,
  tax_id text,          -- BIN / TIN
  address_line text,
  city text,
  country text NOT NULL DEFAULT 'BD',
  is_customer boolean NOT NULL DEFAULT false,
  is_supplier boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX party_name_idx ON party (tenant_id, lower(name));
CREATE UNIQUE INDEX party_tax_id_unique ON party (tenant_id, tax_id) WHERE tax_id IS NOT NULL;
ALTER TABLE party ENABLE ROW LEVEL SECURITY;
ALTER TABLE party FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON party USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
