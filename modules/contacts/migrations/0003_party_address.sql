-- More addresses for a contact: where to deliver (a warehouse, a branch), where to send invoices, or another.
CREATE TABLE party_address (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  party_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'delivery' CHECK (kind IN ('delivery', 'invoice', 'other')),
  label text NOT NULL CHECK (btrim(label) <> ''),
  address_line text NOT NULL CHECK (btrim(address_line) <> ''),
  city text,
  country text NOT NULL DEFAULT 'BD',
  phone text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX party_address_party_idx ON party_address (tenant_id, party_id);
ALTER TABLE party_address ENABLE ROW LEVEL SECURITY;
ALTER TABLE party_address FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON party_address USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
