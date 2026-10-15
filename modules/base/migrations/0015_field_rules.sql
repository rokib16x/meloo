-- Field-level permissions: who may see or change one field of a kind of record (for example a product's cost).
CREATE TABLE field_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  entity text NOT NULL,
  field text NOT NULL CHECK (field ~ '^[a-z][a-z0-9_]*$'),
  -- Empty means no extra limit beyond the record's own permissions. Otherwise only people holding one of these groups.
  read_groups text[] NOT NULL DEFAULT '{}',
  write_groups text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, entity, field)
);
ALTER TABLE field_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE field_rule FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON field_rule USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
