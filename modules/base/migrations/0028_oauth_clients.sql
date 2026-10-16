-- OAuth 2 client credentials: an integration signs in with a client id and secret and receives a short-lived access token.
CREATE TABLE api_client (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  -- The person the integration acts as; its tokens carry that person's permissions.
  user_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  secret_hash text NOT NULL,
  scope text NOT NULL DEFAULT 'read' CHECK (scope IN ('read', 'write')),
  areas text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE api_client ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_client FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON api_client USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

ALTER TABLE api_token ADD COLUMN expires_at timestamptz;
ALTER TABLE api_token ADD COLUMN client_id uuid;
ALTER TABLE api_token ADD CONSTRAINT api_token_client_fk FOREIGN KEY (tenant_id, client_id) REFERENCES api_client (tenant_id, id) ON DELETE CASCADE;
