-- Retail: extra barcodes (packs, suppliers' codes) and price lists with quantity breaks.
CREATE TABLE retail_barcode (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  code text NOT NULL CHECK (btrim(code) <> ''),
  -- Scanning this code adds this many units (a carton barcode adds 12).
  pack_qty numeric(24, 6) NOT NULL DEFAULT 1 CHECK (pack_qty > 0),
  label text,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

CREATE TABLE retail_price_list (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  -- The default list applies to everyone with no list of their own.
  is_default boolean NOT NULL DEFAULT false,
  starts_on date,
  ends_on date,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on)
);
CREATE UNIQUE INDEX retail_one_default_list ON retail_price_list (tenant_id) WHERE is_default;

CREATE TABLE retail_price (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  list_id uuid NOT NULL,
  product_id uuid NOT NULL,
  min_qty numeric(24, 6) NOT NULL DEFAULT 1 CHECK (min_qty > 0),
  price numeric(20, 4) NOT NULL CHECK (price >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, list_id, product_id, min_qty),
  FOREIGN KEY (tenant_id, list_id) REFERENCES retail_price_list (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

-- A customer can be on one list (wholesale, staff, loyalty).
CREATE TABLE retail_customer_list (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  party_id uuid NOT NULL,
  list_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, party_id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, list_id) REFERENCES retail_price_list (tenant_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['retail_barcode', 'retail_price_list', 'retail_price', 'retail_customer_list'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
