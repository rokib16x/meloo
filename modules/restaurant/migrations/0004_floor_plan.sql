-- A floor plan: floors, and where each table sits on its floor, its shape, size and colour.
CREATE TABLE rest_floor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  sequence int NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, outlet_id, name),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id)
);
ALTER TABLE rest_floor ENABLE ROW LEVEL SECURITY;
ALTER TABLE rest_floor FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON rest_floor USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

ALTER TABLE rest_table
  ADD COLUMN floor_id uuid,
  ADD COLUMN pos_x int NOT NULL DEFAULT 20 CHECK (pos_x >= 0 AND pos_x <= 4000),
  ADD COLUMN pos_y int NOT NULL DEFAULT 20 CHECK (pos_y >= 0 AND pos_y <= 4000),
  ADD COLUMN width int NOT NULL DEFAULT 100 CHECK (width >= 50 AND width <= 400),
  ADD COLUMN height int NOT NULL DEFAULT 100 CHECK (height >= 50 AND height <= 400),
  ADD COLUMN shape text NOT NULL DEFAULT 'square' CHECK (shape IN ('square', 'round')),
  ADD COLUMN color smallint NOT NULL DEFAULT 1 CHECK (color >= 0 AND color <= 5),
  ADD FOREIGN KEY (tenant_id, floor_id) REFERENCES rest_floor (tenant_id, id) ON DELETE SET NULL (floor_id);

-- Tables that already exist go on a "Main floor" for their outlet, laid out in rows of five.
INSERT INTO rest_floor (tenant_id, outlet_id, name) SELECT DISTINCT tenant_id, outlet_id, 'Main floor' FROM rest_table;
UPDATE rest_table t SET floor_id = f.id,
  pos_x = 20 + ((s.rn - 1) % 5) * 130,
  pos_y = 20 + ((s.rn - 1) / 5) * 130
FROM rest_floor f, (SELECT id, row_number() OVER (PARTITION BY tenant_id, outlet_id ORDER BY name) AS rn FROM rest_table) s
WHERE f.tenant_id = t.tenant_id AND f.outlet_id = t.outlet_id AND f.name = 'Main floor' AND s.id = t.id;
