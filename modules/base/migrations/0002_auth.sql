-- Sign-in: password lockout counters, server-side sessions, and tenant lookup by slug.

ALTER TABLE app_user
  ADD COLUMN failed_logins int NOT NULL DEFAULT 0,
  ADD COLUMN locked_until timestamptz;

-- Only a hash of the session token is stored; a database leak does not leak live sessions.
CREATE TABLE session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX session_user_idx ON session (user_id);
ALTER TABLE session ENABLE ROW LEVEL SECURITY;
ALTER TABLE session FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON session USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- The sign-in form knows a tenant slug, not its id. This is the one lookup allowed before a tenant is bound;
-- it returns nothing but the id and runs with the owner's rights so row-level security does not hide it.
CREATE FUNCTION tenant_id_by_slug(p_slug text) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT id FROM tenant WHERE slug = p_slug $$;
