-- Restaurant and cafe: tables, open tabs, kitchen tickets, modifiers and recipes.
CREATE TABLE rest_table (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  seats int NOT NULL DEFAULT 2 CHECK (seats > 0),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, outlet_id, name),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id)
);

-- Which station prepares a menu item (kitchen or bar). Items without a row go to the kitchen.
CREATE TABLE rest_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  station text NOT NULL DEFAULT 'kitchen' CHECK (station IN ('kitchen', 'bar')),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, product_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

-- Choices a guest can add to an item: size, milk, extra cheese...
CREATE TABLE rest_modifier_group (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  min_select int NOT NULL DEFAULT 0 CHECK (min_select >= 0),
  max_select int NOT NULL DEFAULT 1 CHECK (max_select >= 1),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  CHECK (min_select <= max_select)
);
CREATE TABLE rest_modifier (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  group_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  extra_price numeric(20, 2) NOT NULL DEFAULT 0 CHECK (extra_price >= 0),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, group_id, name),
  FOREIGN KEY (tenant_id, group_id) REFERENCES rest_modifier_group (tenant_id, id) ON DELETE CASCADE
);
-- Stock a choice uses on top of the recipe (an extra shot of espresso).
CREATE TABLE rest_modifier_ingredient (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  modifier_id uuid NOT NULL,
  product_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, modifier_id, product_id),
  FOREIGN KEY (tenant_id, modifier_id) REFERENCES rest_modifier (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);
CREATE TABLE rest_product_group (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  group_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, product_id, group_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, group_id) REFERENCES rest_modifier_group (tenant_id, id) ON DELETE CASCADE
);

-- A recipe says what one serving of a menu item uses from stock.
CREATE TABLE rest_recipe (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  yield_qty numeric(24, 6) NOT NULL DEFAULT 1 CHECK (yield_qty > 0),
  note text,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, product_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);
CREATE TABLE rest_recipe_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  recipe_id uuid NOT NULL,
  product_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, recipe_id, product_id),
  FOREIGN KEY (tenant_id, recipe_id) REFERENCES rest_recipe (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

-- An open tab: what a table (or a takeaway customer) has ordered so far, paid later through the till.
CREATE TABLE rest_tab (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  table_id uuid,
  number text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'void')),
  guests int NOT NULL DEFAULT 1 CHECK (guests >= 0),
  note text,
  opened_by uuid NOT NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  pos_order_id uuid,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, table_id) REFERENCES rest_table (tenant_id, id),
  FOREIGN KEY (tenant_id, opened_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, pos_order_id) REFERENCES pos_order (tenant_id, id),
  CHECK ((status = 'open') = (closed_at IS NULL))
);
-- A table has at most one open tab.
CREATE UNIQUE INDEX rest_tab_one_open_per_table ON rest_tab (tenant_id, table_id) WHERE status = 'open' AND table_id IS NOT NULL;

CREATE TABLE rest_ticket (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  tab_id uuid NOT NULL,
  number text NOT NULL,
  station text NOT NULL CHECK (station IN ('kitchen', 'bar')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'preparing', 'ready', 'served')),
  created_at timestamptz NOT NULL DEFAULT now(),
  ready_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, tab_id) REFERENCES rest_tab (tenant_id, id)
);
CREATE INDEX rest_ticket_active_idx ON rest_ticket (tenant_id, outlet_id, status) WHERE status <> 'served';

CREATE TABLE rest_tab_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  tab_id uuid NOT NULL,
  seq int NOT NULL,
  product_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  unit_price numeric(20, 4) NOT NULL CHECK (unit_price >= 0),
  -- The chosen options as they were when ordered: [{"id": ..., "name": ..., "extra": "0.50"}].
  modifiers jsonb NOT NULL DEFAULT '[]',
  note text,
  station text NOT NULL DEFAULT 'kitchen' CHECK (station IN ('kitchen', 'bar')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'sent', 'void')),
  ticket_id uuid,
  voided_by uuid,
  UNIQUE (tenant_id, id),
  UNIQUE (tab_id, seq),
  FOREIGN KEY (tenant_id, tab_id) REFERENCES rest_tab (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES rest_ticket (tenant_id, id),
  FOREIGN KEY (tenant_id, voided_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE rest_ticket_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL,
  tab_line_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL,
  item_name text NOT NULL,
  options text,
  note text,
  voided boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES rest_ticket (tenant_id, id),
  FOREIGN KEY (tenant_id, tab_line_id) REFERENCES rest_tab_line (tenant_id, id)
);

-- Ingredients a paid tab should have used but the shelf did not have. Payment is never blocked by missing stock.
CREATE TABLE rest_stock_shortage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  tab_id uuid NOT NULL,
  product_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, tab_id) REFERENCES rest_tab (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rest_table', 'rest_item', 'rest_modifier_group', 'rest_modifier', 'rest_modifier_ingredient', 'rest_product_group', 'rest_recipe', 'rest_recipe_line',
                           'rest_tab', 'rest_ticket', 'rest_tab_line', 'rest_ticket_line', 'rest_stock_shortage'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    -- A paid or void tab is history; tickets are never deleted.
    REVOKE DELETE, TRUNCATE ON rest_tab, rest_ticket, rest_ticket_line, rest_stock_shortage FROM meloo_app;
  END IF;
END $$;
