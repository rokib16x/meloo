-- Each company's sign-in policy. It can only make things stricter than the built-in baseline (ten characters).
CREATE TABLE auth_policy (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  min_length integer NOT NULL DEFAULT 10 CHECK (min_length BETWEEN 10 AND 64),
  require_mixed_case boolean NOT NULL DEFAULT false,
  require_digit boolean NOT NULL DEFAULT false,
  require_symbol boolean NOT NULL DEFAULT false,
  -- Sign people out after this many minutes without using the system. Empty means only the seven-day limit applies.
  idle_minutes integer CHECK (idle_minutes IS NULL OR idle_minutes BETWEEN 5 AND 1440),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE auth_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_policy FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON auth_policy USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
