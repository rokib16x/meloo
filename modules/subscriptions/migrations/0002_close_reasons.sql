-- Why customers leave. A subscription is closed with a reason from a list the company keeps, and the churn report adds them up.
CREATE TABLE sub_close_reason (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);
ALTER TABLE sub_close_reason ENABLE ROW LEVEL SECURITY;
ALTER TABLE sub_close_reason FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sub_close_reason USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

ALTER TABLE sub_subscription ADD COLUMN close_reason_id uuid;
ALTER TABLE sub_subscription ADD CONSTRAINT sub_subscription_close_reason_fk FOREIGN KEY (tenant_id, close_reason_id) REFERENCES sub_close_reason (tenant_id, id);

-- Companies that already use Subscriptions get the usual reasons too (new ones get them when the app is installed).
INSERT INTO sub_close_reason (tenant_id, name)
SELECT m.tenant_id, r.name FROM module_state m, (VALUES ('Too expensive'), ('Missing features'), ('Switched to a competitor'), ('No longer needed'), ('Unhappy with service'), ('Other')) AS r(name)
 WHERE m.module = 'subscriptions' AND m.state = 'installed'
ON CONFLICT DO NOTHING;
