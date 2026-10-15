-- Promotions that only apply when a code is typed (a coupon), with an optional cap on how many sales may use it.
ALTER TABLE retail_promo ADD COLUMN code text CHECK (code IS NULL OR code ~ '^[A-Z0-9-]{3,30}$');
ALTER TABLE retail_promo ADD COLUMN max_uses int CHECK (max_uses IS NULL OR max_uses > 0);
CREATE UNIQUE INDEX retail_promo_code ON retail_promo (tenant_id, code) WHERE code IS NOT NULL;
CREATE TABLE retail_coupon_use (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  promo_id uuid NOT NULL,
  order_id uuid NOT NULL,
  used_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, promo_id, order_id),
  FOREIGN KEY (tenant_id, promo_id) REFERENCES retail_promo (tenant_id, id)
);
ALTER TABLE retail_coupon_use ENABLE ROW LEVEL SECURITY;
ALTER TABLE retail_coupon_use FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON retail_coupon_use USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
