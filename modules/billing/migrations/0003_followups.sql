-- Reminders sent to customers about overdue invoices, so nobody is nagged twice in a week.
CREATE TABLE followup_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  party_id uuid NOT NULL,
  level int NOT NULL CHECK (level BETWEEN 1 AND 3),
  overdue_total numeric(20, 2) NOT NULL,
  sent_by uuid NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, sent_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX followup_party_idx ON followup_log (tenant_id, party_id, sent_at DESC);
ALTER TABLE followup_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE followup_log FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON followup_log USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
