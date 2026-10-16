-- Saved replies agents can drop into an answer, and a link from a merged ticket to the one it was merged into.
CREATE TABLE helpdesk_canned (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  -- May use {customer}, {agent}, {number} and {subject}.
  body text NOT NULL CHECK (btrim(body) <> '' AND length(body) <= 2000),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);
ALTER TABLE helpdesk_canned ENABLE ROW LEVEL SECURITY;
ALTER TABLE helpdesk_canned FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON helpdesk_canned USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

ALTER TABLE helpdesk_ticket ADD COLUMN merged_into uuid;
ALTER TABLE helpdesk_ticket ADD CONSTRAINT helpdesk_ticket_merged_fk FOREIGN KEY (tenant_id, merged_into) REFERENCES helpdesk_ticket (tenant_id, id);
ALTER TABLE helpdesk_ticket ADD CONSTRAINT helpdesk_ticket_merged_self CHECK (merged_into IS NULL OR merged_into <> id);
