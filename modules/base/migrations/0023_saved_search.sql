-- Favourite searches: a list screen's filters, grouping and view saved under a name, for yourself or shared with the company.
CREATE TABLE saved_search (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  base text NOT NULL CHECK (base ~ '^/[A-Za-z0-9/_-]*$' AND length(base) <= 120),
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 60),
  query text NOT NULL DEFAULT '' CHECK (length(query) <= 500),
  is_shared boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, user_id, base, name),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX saved_search_idx ON saved_search (tenant_id, base);
ALTER TABLE saved_search ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_search FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON saved_search USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
