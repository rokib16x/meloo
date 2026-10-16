-- Quality alerts: a problem to follow through to a fix. A failed check raises one by itself; people can also raise them by hand.
CREATE TABLE q_alert (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 160),
  description text CHECK (description IS NULL OR length(description) <= 2000),
  product_id uuid,
  lot_code text CHECK (lot_code IS NULL OR length(lot_code) <= 60),
  -- The failed check that raised it, when it was raised by one.
  check_id uuid,
  priority smallint NOT NULL DEFAULT 1 CHECK (priority BETWEEN 0 AND 3),
  stage text NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'in_progress', 'solved')),
  assigned_to uuid,
  root_cause text CHECK (root_cause IS NULL OR length(root_cause) <= 1000),
  corrective_action text CHECK (corrective_action IS NULL OR length(corrective_action) <= 1000),
  preventive_action text CHECK (preventive_action IS NULL OR length(preventive_action) <= 1000),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  solved_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK ((stage = 'solved') = (solved_at IS NOT NULL)),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, check_id) REFERENCES q_check (tenant_id, id) ON DELETE SET NULL (check_id),
  FOREIGN KEY (tenant_id, assigned_to) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX q_alert_open ON q_alert (tenant_id, stage, priority DESC);
-- One alert per failed check.
CREATE UNIQUE INDEX q_alert_check ON q_alert (check_id) WHERE check_id IS NOT NULL;

ALTER TABLE q_alert ENABLE ROW LEVEL SECURITY;
ALTER TABLE q_alert FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON q_alert USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
