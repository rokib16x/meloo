-- Approvals: rules that hold a sensitive action until someone else says yes, and the requests they create.
CREATE TABLE approval_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  -- What it guards: a kind of document and the action on it (purchase.order / confirm).
  entity text NOT NULL,
  action text NOT NULL,
  -- It applies from this amount upwards. The highest threshold that fits wins, so rules can be tiered.
  min_amount numeric(20, 2) NOT NULL DEFAULT 0 CHECK (min_amount >= 0),
  -- Anyone holding this permission group may decide.
  approver_group text NOT NULL,
  -- Off by default: the person who asked can't approve their own request.
  allow_self boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, entity, action, min_amount)
);

CREATE TABLE approval_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  rule_id uuid NOT NULL,
  entity text NOT NULL,
  record_id uuid NOT NULL,
  action text NOT NULL,
  -- What the thing was worth when asked about, and a short description for the approver ("Purchase order PO-00012").
  amount numeric(20, 2) NOT NULL,
  summary text NOT NULL,
  approver_group text NOT NULL,
  -- pending -> approved or rejected; approved -> consumed once the action goes ahead. cancelled by the requester.
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'consumed')),
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz,
  note text,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, rule_id) REFERENCES approval_rule (tenant_id, id),
  FOREIGN KEY (tenant_id, requested_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, decided_by) REFERENCES app_user (tenant_id, id),
  CHECK ((status IN ('pending', 'cancelled')) = (decided_by IS NULL) OR status = 'cancelled' OR status = 'consumed')
);
-- At most one open request per record and action.
CREATE UNIQUE INDEX approval_one_pending ON approval_request (tenant_id, entity, record_id, action) WHERE status = 'pending';
CREATE INDEX approval_request_status_idx ON approval_request (tenant_id, status, requested_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['approval_rule', 'approval_request'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE DELETE, TRUNCATE ON approval_request FROM meloo_app;
  END IF;
END $$;
