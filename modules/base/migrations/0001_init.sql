-- Meloo core schema: tenants, users, permissions, module state, audit.
-- Every tenant-scoped table is protected by row-level security keyed on app.tenant_id.

CREATE FUNCTION app_tenant() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE TABLE tenant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE tenant ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_self ON tenant USING (id = app_tenant());

CREATE TABLE app_user (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  email text NOT NULL,
  name text NOT NULL,
  password_hash text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email)
);

CREATE TABLE perm_group (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  module text NOT NULL,
  key text NOT NULL,
  label text NOT NULL,
  UNIQUE (tenant_id, key)
);

CREATE TABLE perm_group_implies (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES perm_group(id) ON DELETE CASCADE,
  implied_group_id uuid NOT NULL REFERENCES perm_group(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, implied_group_id)
);

CREATE TABLE role (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  module text,
  name text NOT NULL,
  UNIQUE (tenant_id, name)
);

CREATE TABLE role_group (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES role(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES perm_group(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, group_id)
);

-- scope_type/scope_id are stored now and enforced once outlets exist (Phase 1).
CREATE TABLE user_role (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES role(id) ON DELETE CASCADE,
  scope_type text NOT NULL DEFAULT 'company' CHECK (scope_type IN ('company', 'region', 'outlet')),
  scope_id uuid
);
CREATE UNIQUE INDEX user_role_unique ON user_role
  (user_id, role_id, scope_type, COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'));

CREATE TABLE acl (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  module text NOT NULL,
  group_id uuid NOT NULL REFERENCES perm_group(id) ON DELETE CASCADE,
  entity text NOT NULL,
  can_read boolean NOT NULL DEFAULT false,
  can_write boolean NOT NULL DEFAULT false,
  can_create boolean NOT NULL DEFAULT false,
  can_delete boolean NOT NULL DEFAULT false,
  actions text[] NOT NULL DEFAULT '{}',
  UNIQUE (tenant_id, group_id, entity)
);

CREATE TABLE record_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  module text NOT NULL,
  entity text NOT NULL,
  name text NOT NULL,
  group_id uuid REFERENCES perm_group(id) ON DELETE CASCADE, -- NULL = global rule
  predicate jsonb NOT NULL,
  applies_to text[] NOT NULL DEFAULT '{read,write,delete}'
);

CREATE TABLE menu (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  module text NOT NULL,
  key text NOT NULL,
  parent_key text,
  label text NOT NULL,
  route text,
  group_keys text[] NOT NULL DEFAULT '{}',
  sequence int NOT NULL DEFAULT 10,
  UNIQUE (tenant_id, key)
);

CREATE TABLE module_state (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  module text NOT NULL,
  version text NOT NULL,
  state text NOT NULL CHECK (state IN ('installed', 'disabled')),
  installed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, module)
);

CREATE TABLE module_data (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  module text NOT NULL,
  table_name text NOT NULL CHECK (table_name ~ '^[a-z][a-z0-9_]*$'),
  row_id uuid NOT NULL,
  noupdate boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id, module, table_name, row_id)
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  actor_id uuid,
  action text NOT NULL,
  entity text,
  entity_id text,
  detail jsonb,
  at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['app_user','perm_group','perm_group_implies','role','role_group','user_role',
                           'acl','record_rule','menu','module_state','module_data','audit_log']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  -- The audit trail is append-only for the app role.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM meloo_app;
  END IF;
END $$;
