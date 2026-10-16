-- Results of API writes sent with an Idempotency-Key, kept for a day so a retry gets the same answer instead of doing the work twice.
CREATE TABLE api_idempotency (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  key text NOT NULL CHECK (length(key) BETWEEN 1 AND 200),
  request_hash text NOT NULL,
  status int,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, key)
);
CREATE INDEX api_idempotency_age_idx ON api_idempotency (created_at);
ALTER TABLE api_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_idempotency FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON api_idempotency USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
