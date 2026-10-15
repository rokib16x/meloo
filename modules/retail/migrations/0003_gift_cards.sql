-- Gift cards: a code, and a ledger of what was loaded onto it and spent from it.
CREATE TABLE retail_gift_card (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9-]{8,24}$'),
  party_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE TABLE retail_gift_entry (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  card_id uuid NOT NULL,
  amount numeric(20, 2) NOT NULL CHECK (amount <> 0),
  reason text NOT NULL CHECK (reason IN ('issue', 'topup', 'redeem', 'adjust')),
  order_id uuid,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, card_id) REFERENCES retail_gift_card (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
-- One sale spends a card once.
CREATE UNIQUE INDEX retail_gift_once ON retail_gift_entry (tenant_id, order_id, card_id, reason) WHERE order_id IS NOT NULL;
CREATE INDEX retail_gift_card_idx ON retail_gift_entry (tenant_id, card_id);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['retail_gift_card', 'retail_gift_entry'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON retail_gift_entry FROM meloo_app;
  END IF;
END $$;
