-- Customer ratings. Closing a ticket makes a rating request with a secret link; the customer gives 1 to 5 stars (once) and may add a comment.
-- The agent and team at closing time are copied, so later reassigning a ticket does not change whose rating it was.
CREATE TABLE helpdesk_rating (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  ticket_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  team_id uuid NOT NULL,
  agent_id uuid,
  stars smallint CHECK (stars BETWEEN 1 AND 5),
  comment text CHECK (comment IS NULL OR length(comment) <= 1000),
  requested_at timestamptz NOT NULL DEFAULT now(),
  rated_at timestamptz,
  PRIMARY KEY (tenant_id, ticket_id),
  CHECK ((stars IS NULL) = (rated_at IS NULL)),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES helpdesk_ticket (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, team_id) REFERENCES helpdesk_team (tenant_id, id),
  FOREIGN KEY (tenant_id, agent_id) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX helpdesk_rating_agent_idx ON helpdesk_rating (tenant_id, agent_id) WHERE stars IS NOT NULL;

ALTER TABLE helpdesk_rating ENABLE ROW LEVEL SECURITY;
ALTER TABLE helpdesk_rating FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON helpdesk_rating USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
