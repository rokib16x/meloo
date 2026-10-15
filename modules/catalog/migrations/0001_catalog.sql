-- Units of measure, product categories and products.

CREATE TABLE uom_category (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

-- ratio: how many of the category's base unit one of this unit equals (kg is the base, so g has ratio 0.001).
CREATE TABLE uom (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  category_id uuid NOT NULL,
  name text NOT NULL,
  ratio numeric(24, 10) NOT NULL CHECK (ratio > 0),
  is_base boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES uom_category (tenant_id, id),
  CHECK (NOT is_base OR ratio = 1)
);
CREATE UNIQUE INDEX uom_one_base_per_category ON uom (category_id) WHERE is_base;

CREATE TABLE product_category (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE product (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  sku text NOT NULL CHECK (btrim(sku) <> ''),
  barcode text,
  name text NOT NULL CHECK (btrim(name) <> ''),
  description text,
  kind text NOT NULL DEFAULT 'goods' CHECK (kind IN ('goods', 'service')),
  category_id uuid,
  uom_id uuid NOT NULL,
  sale_price numeric(20, 4) NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  cost numeric(20, 4) NOT NULL DEFAULT 0 CHECK (cost >= 0),
  -- lot: batch numbers; lot_expiry: batch numbers with an expiry date (pharmacy, frozen food).
  tracking text NOT NULL DEFAULT 'none' CHECK (tracking IN ('none', 'lot', 'lot_expiry')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, sku),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES product_category (tenant_id, id),
  FOREIGN KEY (tenant_id, uom_id) REFERENCES uom (tenant_id, id),
  CHECK (kind = 'goods' OR tracking = 'none')
);
CREATE UNIQUE INDEX product_barcode_unique ON product (tenant_id, barcode) WHERE barcode IS NOT NULL;
CREATE INDEX product_name_idx ON product (tenant_id, lower(name));

-- Convert a quantity between two units of the same category, exactly (numeric, no floating point).
CREATE FUNCTION uom_convert(qty numeric, from_uom uuid, to_uom uuid) RETURNS numeric LANGUAGE plpgsql STABLE AS
$$
DECLARE f record; t record;
BEGIN
  SELECT category_id, ratio INTO f FROM uom WHERE id = from_uom;
  SELECT category_id, ratio INTO t FROM uom WHERE id = to_uom;
  IF f IS NULL OR t IS NULL THEN RAISE EXCEPTION 'unknown unit'; END IF;
  IF f.category_id <> t.category_id THEN RAISE EXCEPTION 'cannot convert between different kinds of unit'; END IF;
  RETURN qty * f.ratio / t.ratio;
END
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['uom_category', 'uom', 'product_category', 'product'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
