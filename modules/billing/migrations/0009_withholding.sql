-- Withholding tax: a share of a payment held back and paid to the tax authority by the payer
-- (we hold back from a supplier; a customer holds back from us). Chosen when the payment is recorded.
CREATE TABLE withholding_category (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  rate numeric(7, 4) NOT NULL CHECK (rate > 0 AND rate <= 100),
  -- sales: tax a customer withholds from what they pay us. purchase: tax we withhold from what we pay a supplier.
  scope text NOT NULL DEFAULT 'purchase' CHECK (scope IN ('sales', 'purchase', 'both')),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);
ALTER TABLE withholding_category ENABLE ROW LEVEL SECURITY;
ALTER TABLE withholding_category FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON withholding_category USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

ALTER TABLE payment
  ADD COLUMN withholding_category_id uuid,
  ADD COLUMN withholding_amount numeric(20, 2) NOT NULL DEFAULT 0 CHECK (withholding_amount >= 0),
  ADD FOREIGN KEY (tenant_id, withholding_category_id) REFERENCES withholding_category (tenant_id, id);
