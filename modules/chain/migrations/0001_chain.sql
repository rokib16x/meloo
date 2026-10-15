-- Chains and franchises: outlet groups, franchise terms, central menus, and price pushes.
CREATE TABLE chain_group (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  note text,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);
CREATE TABLE chain_group_member (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  group_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, group_id, outlet_id),
  FOREIGN KEY (tenant_id, group_id) REFERENCES chain_group (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id)
);

-- Who runs an outlet and on what terms.
CREATE TABLE chain_outlet (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  ownership text NOT NULL DEFAULT 'company' CHECK (ownership IN ('company', 'franchise')),
  franchisee_id uuid,
  royalty_pct numeric(7, 4) NOT NULL DEFAULT 0 CHECK (royalty_pct >= 0 AND royalty_pct <= 100),
  marketing_pct numeric(7, 4) NOT NULL DEFAULT 0 CHECK (marketing_pct >= 0 AND marketing_pct <= 100),
  opened_on date,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, outlet_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, franchisee_id) REFERENCES party (tenant_id, id),
  CHECK ((ownership = 'franchise') = (franchisee_id IS NOT NULL)),
  CHECK (ownership = 'franchise' OR (royalty_pct = 0 AND marketing_pct = 0))
);

-- A central menu: the products an outlet may sell. An outlet with no menu sells everything.
CREATE TABLE chain_menu (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);
CREATE TABLE chain_menu_item (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  menu_id uuid NOT NULL,
  product_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, menu_id, product_id),
  FOREIGN KEY (tenant_id, menu_id) REFERENCES chain_menu (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);
CREATE TABLE chain_menu_outlet (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  menu_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, outlet_id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, menu_id) REFERENCES chain_menu (tenant_id, id) ON DELETE CASCADE
);

-- A price push: new prices for chosen outlets from a date. Drafted, reviewed, then pushed; a cancelled push stops applying.
CREATE TABLE chain_price_push (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  effective_from date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pushed', 'cancelled')),
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  pushed_by uuid,
  pushed_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, pushed_by) REFERENCES app_user (tenant_id, id),
  CHECK ((status = 'pushed') = (pushed_at IS NOT NULL) OR status = 'cancelled')
);
CREATE TABLE chain_price_push_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  push_id uuid NOT NULL,
  product_id uuid NOT NULL,
  price numeric(20, 4) NOT NULL CHECK (price >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, push_id, product_id),
  FOREIGN KEY (tenant_id, push_id) REFERENCES chain_price_push (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);
CREATE TABLE chain_price_push_target (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  push_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, push_id, outlet_id),
  FOREIGN KEY (tenant_id, push_id) REFERENCES chain_price_push (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id)
);
-- What a push wrote: one row per outlet and product. History is kept; the newest applicable row is the price.
CREATE TABLE chain_outlet_price (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  push_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  product_id uuid NOT NULL,
  price numeric(20, 4) NOT NULL CHECK (price >= 0),
  effective_from date NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, push_id, outlet_id, product_id),
  FOREIGN KEY (tenant_id, push_id) REFERENCES chain_price_push (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);
CREATE INDEX chain_outlet_price_lookup ON chain_outlet_price (tenant_id, outlet_id, product_id, effective_from DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['chain_group', 'chain_group_member', 'chain_outlet', 'chain_menu', 'chain_menu_item', 'chain_menu_outlet', 'chain_price_push', 'chain_price_push_line', 'chain_price_push_target', 'chain_outlet_price'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON chain_outlet_price FROM meloo_app;
    REVOKE DELETE, TRUNCATE ON chain_price_push, chain_price_push_line, chain_price_push_target FROM meloo_app;
  END IF;
END $$;
