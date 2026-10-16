-- Recurring billing: a plan says how often, a subscription says who pays what, and an invoice is drafted each period.
CREATE TABLE sub_plan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  interval_count int NOT NULL DEFAULT 1 CHECK (interval_count BETWEEN 1 AND 60),
  interval_unit text NOT NULL DEFAULT 'month' CHECK (interval_unit IN ('week', 'month', 'year')),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE sub_subscription (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  customer_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'active', 'paused', 'closed')),
  start_date date NOT NULL,
  -- The next period to bill starts on this day.
  next_invoice_date date NOT NULL,
  end_date date,
  -- Post the invoice as soon as it is drafted.
  auto_post boolean NOT NULL DEFAULT false,
  terms_days int NOT NULL DEFAULT 0 CHECK (terms_days BETWEEN 0 AND 365),
  closed_at timestamptz,
  close_reason text,
  last_error text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (end_date IS NULL OR end_date >= start_date),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, plan_id) REFERENCES sub_plan (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX sub_due_idx ON sub_subscription (tenant_id, next_invoice_date) WHERE state = 'active';

CREATE TABLE sub_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL,
  seq int NOT NULL,
  product_id uuid,
  description text NOT NULL CHECK (btrim(description) <> ''),
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  unit_price numeric(20, 4) NOT NULL CHECK (unit_price >= 0),
  tax_rate numeric(7, 4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  line_total numeric(20, 2) GENERATED ALWAYS AS (round(qty * unit_price, 2)) STORED,
  UNIQUE (tenant_id, id),
  UNIQUE (subscription_id, seq),
  FOREIGN KEY (tenant_id, subscription_id) REFERENCES sub_subscription (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

-- One row per period billed: a period is never billed twice, even if two workers run at once.
CREATE TABLE sub_invoice (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL,
  period_from date NOT NULL,
  period_to date NOT NULL,
  invoice_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, period_from),
  FOREIGN KEY (tenant_id, subscription_id) REFERENCES sub_subscription (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sub_plan', 'sub_subscription', 'sub_line', 'sub_invoice'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
