-- API tokens can be limited to some areas (the first part of an entity name: sales, crm, hr...). Empty means every area the person may use.
ALTER TABLE api_token ADD COLUMN areas text[] NOT NULL DEFAULT '{}';

-- The change feed: one row for every record created, changed or deleted, so integrations can poll "what happened since id N" instead of rereading everything.
-- It carries only what happened to which record; the data itself is read through the normal API, with the reader's own permissions.
CREATE TABLE api_event (
  id bigserial PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  type text NOT NULL,
  entity text NOT NULL,
  record_id uuid NOT NULL,
  actor_id uuid,
  fields text[]
);
CREATE INDEX api_event_tenant_id ON api_event (tenant_id, id);
CREATE INDEX api_event_at ON api_event (at);
ALTER TABLE api_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_event FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON api_event USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
