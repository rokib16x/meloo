-- Custom fields: extra details a company adds to its own records (a customer's trade licence number, a product's shelf life).
CREATE TABLE custom_field (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  entity text NOT NULL,
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label text NOT NULL CHECK (btrim(label) <> ''),
  type text NOT NULL CHECK (type IN ('text', 'multiline', 'number', 'date', 'boolean', 'select')),
  options jsonb NOT NULL DEFAULT '[]',
  required boolean NOT NULL DEFAULT false,
  help text,
  sequence int NOT NULL DEFAULT 100,
  -- Switching a field off hides it; what people entered is kept.
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, entity, key)
);
CREATE TABLE custom_value (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  field_id uuid NOT NULL,
  record_id uuid NOT NULL,
  value jsonb NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, field_id, record_id),
  FOREIGN KEY (tenant_id, field_id) REFERENCES custom_field (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, updated_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX custom_value_record_idx ON custom_value (tenant_id, record_id);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['custom_field', 'custom_value'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
