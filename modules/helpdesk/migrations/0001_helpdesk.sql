-- Customer support: teams, tickets moving through stages, and service-level targets.
CREATE TABLE helpdesk_stage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  seq int NOT NULL DEFAULT 10,
  -- A ticket in a closing stage is finished (solved or cancelled).
  is_closing boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE helpdesk_team (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  -- manual: an agent picks tickets up. balanced: a new ticket goes to the member with the fewest open ones.
  assignment text NOT NULL DEFAULT 'manual' CHECK (assignment IN ('manual', 'balanced')),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);

CREATE TABLE helpdesk_team_member (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  team_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (team_id, user_id),
  FOREIGN KEY (tenant_id, team_id) REFERENCES helpdesk_team (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id)
);

-- A promise: tickets of a team at this priority or higher get a first answer, or a solution, within so many hours.
CREATE TABLE helpdesk_sla (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  team_id uuid,
  min_priority smallint NOT NULL DEFAULT 0 CHECK (min_priority BETWEEN 0 AND 3),
  kind text NOT NULL CHECK (kind IN ('first_response', 'resolution')),
  target_hours numeric(8, 2) NOT NULL CHECK (target_hours > 0),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, team_id) REFERENCES helpdesk_team (tenant_id, id)
);

CREATE TABLE helpdesk_ticket (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  number text NOT NULL,
  subject text NOT NULL CHECK (btrim(subject) <> ''),
  description text,
  team_id uuid NOT NULL,
  stage_id uuid NOT NULL,
  priority smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),
  customer_id uuid,
  customer_email text,
  assignee_id uuid,
  channel text NOT NULL DEFAULT 'manual' CHECK (channel IN ('manual', 'email', 'portal', 'phone')),
  first_response_at timestamptz,
  closed_at timestamptz,
  first_response_due timestamptz,
  resolution_due timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, team_id) REFERENCES helpdesk_team (tenant_id, id),
  FOREIGN KEY (tenant_id, stage_id) REFERENCES helpdesk_stage (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, assignee_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX helpdesk_ticket_board_idx ON helpdesk_ticket (tenant_id, team_id, stage_id);
CREATE INDEX helpdesk_ticket_open_idx ON helpdesk_ticket (tenant_id, assignee_id) WHERE closed_at IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['helpdesk_stage', 'helpdesk_team', 'helpdesk_team_member', 'helpdesk_sla', 'helpdesk_ticket'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
