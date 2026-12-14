-- A customer screen on another device (a tablet facing the customer) follows the till through a link with a secret in it.
-- The till writes what is on the basket here; the screen reads it with the secret. Only a hash of the secret is kept.
CREATE TABLE pos_display (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  state jsonb NOT NULL DEFAULT '{}',
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES pos_session (tenant_id, id)
);
CREATE INDEX pos_display_session ON pos_display (tenant_id, session_id);
ALTER TABLE pos_display ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_display FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pos_display USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- Cash put into or taken out of the drawer during a shift (a float top-up, a bank drop, petty cash). It counts in the cash expected at closing.
CREATE TABLE pos_cash_move (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  session_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('in', 'out')),
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL DEFAULT '',
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id) REFERENCES pos_session (tenant_id, id)
);
CREATE INDEX pos_cash_move_session ON pos_cash_move (tenant_id, session_id);
ALTER TABLE pos_cash_move ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_cash_move FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON pos_cash_move USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
REVOKE UPDATE, DELETE, TRUNCATE ON pos_cash_move FROM meloo_app;
