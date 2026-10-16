-- Dashboards people put together themselves: a board holds tiles, and each tile shows one number or one breakdown that an app offers.
-- A tile stores only which measure to show and for how long a period; the figures are read live, with the viewer's own permissions.
CREATE TABLE dash_board (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  owner_id uuid NOT NULL,
  -- A shared board is visible to everyone with the app; only its owner (or a manager) changes it.
  is_shared boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, owner_id, name),
  FOREIGN KEY (tenant_id, owner_id) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE dash_tile (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  board_id uuid NOT NULL,
  seq int NOT NULL,
  metric text NOT NULL CHECK (metric ~ '^[a-z_]+\.[a-z_]+$'),
  -- How a breakdown is drawn (bars or a table). A single number ignores it.
  view text NOT NULL DEFAULT 'bars' CHECK (view IN ('bars', 'table')),
  title text CHECK (title IS NULL OR length(title) <= 80),
  -- Only the most recent days count, for measures that have a period. Empty: all time.
  days int CHECK (days IS NULL OR days IN (7, 30, 90, 365)),
  UNIQUE (tenant_id, id),
  UNIQUE (board_id, seq),
  FOREIGN KEY (tenant_id, board_id) REFERENCES dash_board (tenant_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['dash_board', 'dash_tile'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
