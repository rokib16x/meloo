-- Maintenance: the equipment a company keeps running, requests to fix it, and preventive plans that raise a request on a schedule.
CREATE TABLE mt_equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  serial text CHECK (serial IS NULL OR length(serial) <= 80),
  category text CHECK (category IS NULL OR length(category) <= 60),
  place text CHECK (place IS NULL OR length(place) <= 120),
  responsible_id uuid,
  purchased_on date,
  warranty_until date,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  FOREIGN KEY (tenant_id, responsible_id) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE mt_plan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  equipment_id uuid NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 160),
  every_days integer NOT NULL CHECK (every_days BETWEEN 1 AND 3650),
  next_due date NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, equipment_id) REFERENCES mt_equipment (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE mt_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  equipment_id uuid NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 160),
  description text CHECK (description IS NULL OR length(description) <= 4000),
  kind text NOT NULL DEFAULT 'corrective' CHECK (kind IN ('corrective', 'preventive')),
  priority smallint NOT NULL DEFAULT 1 CHECK (priority BETWEEN 0 AND 3),
  stage text NOT NULL DEFAULT 'new' CHECK (stage IN ('new', 'in_progress', 'repaired', 'scrapped')),
  requested_by uuid NOT NULL,
  assignee_id uuid,
  scheduled_for date,
  plan_id uuid,
  hours numeric(8, 2) CHECK (hours IS NULL OR hours >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK ((stage IN ('repaired', 'scrapped')) = (closed_at IS NOT NULL)),
  FOREIGN KEY (tenant_id, equipment_id) REFERENCES mt_equipment (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, assignee_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, plan_id) REFERENCES mt_plan (tenant_id, id) ON DELETE SET NULL (plan_id)
);
CREATE INDEX mt_request_open ON mt_request (tenant_id, stage) WHERE closed_at IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mt_equipment', 'mt_plan', 'mt_request'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
