-- Credit limits, the cost of what was sold (for margins), and monthly sales targets.
CREATE TABLE sales_setting (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  -- Limit for a customer with none of their own. Empty means no limit.
  default_credit_limit numeric(20, 2) CHECK (default_credit_limit IS NULL OR default_credit_limit >= 0),
  -- block: confirming an order over the limit is refused. warn: it goes through with a note on the order.
  credit_mode text NOT NULL DEFAULT 'block' CHECK (credit_mode IN ('block', 'warn'))
);

CREATE TABLE sales_credit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL,
  credit_limit numeric(20, 2) NOT NULL CHECK (credit_limit >= 0),
  -- Empty follows the company setting.
  mode text CHECK (mode IS NULL OR mode IN ('block', 'warn')),
  updated_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, customer_id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, updated_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE sales_target (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  -- First day of the month the target is for.
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  amount numeric(20, 2) NOT NULL CHECK (amount >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, user_id, month),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id)
);

-- What each line cost when the order was confirmed. Set while the order is still a draft; the lines freeze afterwards.
ALTER TABLE sales_line ADD COLUMN unit_cost numeric(20, 4);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sales_setting', 'sales_credit', 'sales_target'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
