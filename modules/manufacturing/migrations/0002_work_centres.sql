-- Routings: where and how long each step of making a product takes. A bill of materials lists its operations; confirming an order turns them into work orders.
CREATE TABLE mrp_work_center (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  code text,
  -- What an hour at this work centre costs (machine and labour), for the cost of operations on an order.
  cost_per_hour numeric(20, 4) NOT NULL DEFAULT 0 CHECK (cost_per_hour >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);

CREATE TABLE mrp_operation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  bom_id uuid NOT NULL,
  seq int NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  work_center_id uuid NOT NULL,
  -- How long the step takes for one batch (the quantity the bill makes).
  minutes numeric(10, 2) NOT NULL CHECK (minutes > 0),
  UNIQUE (tenant_id, id),
  UNIQUE (bom_id, seq),
  FOREIGN KEY (tenant_id, bom_id) REFERENCES mrp_bom (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, work_center_id) REFERENCES mrp_work_center (tenant_id, id)
);

CREATE TABLE mrp_work_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  seq int NOT NULL,
  name text NOT NULL,
  work_center_id uuid NOT NULL,
  planned_minutes numeric(10, 2) NOT NULL CHECK (planned_minutes > 0),
  -- The hourly cost when the order was confirmed, so later changes to the work centre do not rewrite it.
  cost_per_hour numeric(20, 4) NOT NULL DEFAULT 0,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'in_progress', 'done')),
  started_at timestamptz,
  finished_at timestamptz,
  actual_minutes numeric(10, 2) NOT NULL DEFAULT 0 CHECK (actual_minutes >= 0),
  UNIQUE (tenant_id, id),
  UNIQUE (order_id, seq),
  FOREIGN KEY (tenant_id, order_id) REFERENCES mrp_order (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, work_center_id) REFERENCES mrp_work_center (tenant_id, id)
);
CREATE INDEX mrp_work_order_state_idx ON mrp_work_order (tenant_id, state, work_center_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mrp_work_center', 'mrp_operation', 'mrp_work_order'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
