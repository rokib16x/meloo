-- Organisation tree (company -> regions -> outlets) and outlet-scoped permissions.

CREATE TABLE outlet (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES outlet(id),
  kind text NOT NULL CHECK (kind IN ('company', 'region', 'outlet')),
  name text NOT NULL,
  code text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  CHECK ((parent_id IS NULL) = (kind = 'company'))
);
-- Exactly one root (the company) per tenant.
CREATE UNIQUE INDEX outlet_one_root ON outlet (tenant_id) WHERE parent_id IS NULL;
CREATE INDEX outlet_parent_idx ON outlet (parent_id);
ALTER TABLE outlet ENABLE ROW LEVEL SECURITY;
ALTER TABLE outlet FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON outlet USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- Existing tenants get their root company outlet.
INSERT INTO outlet (tenant_id, parent_id, kind, name) SELECT id, NULL, 'company', name FROM tenant;

-- A node and everything below it. Runs as the caller, so row-level security still applies.
CREATE FUNCTION outlet_subtree(root uuid) RETURNS SETOF uuid LANGUAGE sql STABLE AS
$$
  WITH RECURSIVE t(id) AS (
    SELECT id FROM outlet WHERE id = root
    UNION
    SELECT o.id FROM outlet o JOIN t ON o.parent_id = t.id
  )
  SELECT id FROM t
$$;

-- scope_id NULL means the whole company; otherwise a region or outlet and everything below it.
ALTER TABLE user_role ADD CONSTRAINT user_role_scope_fk FOREIGN KEY (scope_id) REFERENCES outlet(id) ON DELETE CASCADE;

-- Only groups marked scopable can be granted for part of the company. Everything else
-- (managing apps, users, roles...) is company-wide only, even if its role is assigned to one outlet.
ALTER TABLE perm_group ADD COLUMN scopable boolean NOT NULL DEFAULT false;
