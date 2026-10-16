-- Teams with members and automatic assignment, lead scoring rules, and a score on every lead.
ALTER TABLE crm_team ADD COLUMN assignment text NOT NULL DEFAULT 'manual' CHECK (assignment IN ('manual', 'balanced'));

CREATE TABLE crm_team_member (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  team_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (team_id, user_id),
  UNIQUE (tenant_id, team_id, user_id),
  FOREIGN KEY (tenant_id, team_id) REFERENCES crm_team (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id)
);

-- A rule adds points to a lead when it matches: source is, revenue or priority is at least, or a detail is filled in.
CREATE TABLE crm_score_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  field text NOT NULL CHECK (field IN ('source', 'expected_revenue', 'priority', 'has_email', 'has_phone', 'has_company')),
  value text CHECK (value IS NULL OR length(value) <= 80),
  points integer NOT NULL CHECK (points BETWEEN -100 AND 100 AND points <> 0),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  CHECK (field IN ('has_email', 'has_phone', 'has_company') OR btrim(COALESCE(value, '')) <> '')
);

ALTER TABLE crm_lead ADD COLUMN score integer NOT NULL DEFAULT 0;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['crm_team_member', 'crm_score_rule'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
