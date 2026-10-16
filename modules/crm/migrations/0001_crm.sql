-- CRM: leads and opportunities in one table, a pipeline of stages, why deals were lost, tags and sales teams.
CREATE TABLE crm_stage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  seq int NOT NULL DEFAULT 10,
  -- The chance of winning a deal that reaches this stage, in percent.
  probability numeric(5, 2) NOT NULL DEFAULT 0 CHECK (probability BETWEEN 0 AND 100),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE crm_lost_reason (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE crm_tag (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE crm_team (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  leader_id uuid,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, leader_id) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE crm_lead (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  -- A lead is an unqualified enquiry; an opportunity is being worked in the pipeline and has a stage.
  kind text NOT NULL DEFAULT 'lead' CHECK (kind IN ('lead', 'opportunity')),
  stage_id uuid,
  contact_id uuid,
  contact_name text,
  company_name text,
  email text,
  phone text,
  expected_revenue numeric(20, 2) NOT NULL DEFAULT 0 CHECK (expected_revenue >= 0),
  probability numeric(5, 2) NOT NULL DEFAULT 10 CHECK (probability BETWEEN 0 AND 100),
  priority smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  owner_id uuid,
  team_id uuid,
  expected_close date,
  state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'won', 'lost')),
  lost_reason_id uuid,
  closed_at timestamptz,
  source text,
  notes text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (kind = 'lead' OR stage_id IS NOT NULL),
  FOREIGN KEY (tenant_id, stage_id) REFERENCES crm_stage (tenant_id, id),
  FOREIGN KEY (tenant_id, contact_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, owner_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, team_id) REFERENCES crm_team (tenant_id, id),
  FOREIGN KEY (tenant_id, lost_reason_id) REFERENCES crm_lost_reason (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX crm_lead_pipeline_idx ON crm_lead (tenant_id, state, kind, stage_id);
CREATE INDEX crm_lead_owner_idx ON crm_lead (tenant_id, owner_id) WHERE state = 'open';

CREATE TABLE crm_lead_tag (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  lead_id uuid NOT NULL,
  tag_id uuid NOT NULL,
  PRIMARY KEY (lead_id, tag_id),
  FOREIGN KEY (tenant_id, lead_id) REFERENCES crm_lead (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, tag_id) REFERENCES crm_tag (tenant_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['crm_stage', 'crm_lost_reason', 'crm_tag', 'crm_team', 'crm_lead', 'crm_lead_tag'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
