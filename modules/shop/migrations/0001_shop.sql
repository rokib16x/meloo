-- Online shop: which products are for sale on the website, and the shop's rules. Orders become ordinary sales orders.
CREATE TABLE shop_setting (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  -- Nothing is shown until the shop is opened.
  is_open boolean NOT NULL DEFAULT false,
  -- The person web orders are made as (they need the sales and contacts roles), and the outlet they belong to.
  seller_id uuid,
  outlet_id uuid,
  -- Prices on the shop are before tax; this is added on top, as a percentage.
  tax_rate numeric(7, 4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  delivery_fee numeric(14, 2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  -- A service product the delivery fee is booked to; no fee is charged without one.
  delivery_product_id uuid,
  min_order numeric(14, 2) NOT NULL DEFAULT 0 CHECK (min_order >= 0),
  pay_on_delivery boolean NOT NULL DEFAULT true,
  intro text CHECK (intro IS NULL OR length(intro) <= 1000),
  FOREIGN KEY (tenant_id, seller_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, delivery_product_id) REFERENCES product (tenant_id, id)
);

CREATE TABLE shop_product (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  headline text CHECK (headline IS NULL OR length(headline) <= 200),
  description text CHECK (description IS NULL OR length(description) <= 4000),
  position integer NOT NULL DEFAULT 100,
  PRIMARY KEY (tenant_id, product_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id) ON DELETE CASCADE
);

-- Where an order came from, on the sales order itself: lets staff find web orders.
CREATE TABLE shop_order (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  pay_method text NOT NULL CHECK (pay_method IN ('online', 'cash_on_delivery')),
  contact_phone text,
  delivery_address text,
  note text,
  invoice_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, order_id),
  FOREIGN KEY (tenant_id, order_id) REFERENCES sales_order (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['shop_setting', 'shop_product', 'shop_order'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
