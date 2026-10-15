-- Stock can be revalued after the fact (freight, duty and other landed costs arrive after the goods).
-- Only this function may change stock value outside a movement, and it leaves a permanent record.

CREATE TABLE stock_revaluation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  lot_id uuid,
  amount numeric(20, 2) NOT NULL,
  ref_type text,
  ref_id uuid,
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, lot_id) REFERENCES lot (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
ALTER TABLE stock_revaluation ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_revaluation FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON stock_revaluation USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

CREATE FUNCTION stock_revalue(p_tenant uuid, p_product uuid, p_lot uuid, p_delta numeric, p_ref_type text, p_ref_id uuid, p_note text, p_user uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS
$$
DECLARE onhand numeric;
BEGIN
  IF p_tenant IS DISTINCT FROM app_tenant() THEN RAISE EXCEPTION 'wrong company' USING ERRCODE = '42501'; END IF;
  SELECT COALESCE(sum(b.qty), 0) INTO onhand
    FROM stock_balance b JOIN location l ON l.id = b.location_id
   WHERE b.tenant_id = p_tenant AND b.product_id = p_product AND (p_lot IS NULL OR b.lot_id = p_lot)
     AND l.kind = 'internal' AND l.owner_party_id IS NULL;
  IF onhand <= 0 THEN RAISE EXCEPTION 'nothing on hand to revalue' USING ERRCODE = '23514'; END IF;
  UPDATE stock_value SET value = value + p_delta WHERE tenant_id = p_tenant AND product_id = p_product;
  IF p_lot IS NOT NULL THEN
    UPDATE lot SET unit_cost = GREATEST(unit_cost + round(p_delta / onhand, 6), 0) WHERE id = p_lot AND tenant_id = p_tenant;
  END IF;
  INSERT INTO stock_revaluation (tenant_id, product_id, lot_id, amount, ref_type, ref_id, note, created_by)
  VALUES (p_tenant, p_product, p_lot, p_delta, p_ref_type, p_ref_id, p_note, p_user);
END
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON stock_revaluation FROM meloo_app;
  END IF;
END $$;
