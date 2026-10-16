-- Inbound mail: an address (alias) per purpose. A mail service (Postmark, Mailgun, SendGrid, or your own forwarder) posts each message it receives for the
-- alias to the alias's private web address; the message becomes a helpdesk ticket or a CRM lead, or, if it answers a ticket, a note on that ticket.
CREATE TABLE mail_alias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  -- What a message becomes: a helpdesk ticket or a CRM lead.
  target text NOT NULL CHECK (target IN ('ticket', 'lead')),
  -- Only a hash of the secret in the web address is kept; making a new address replaces the old one.
  token_hash text NOT NULL UNIQUE,
  is_active boolean NOT NULL DEFAULT true,
  received integer NOT NULL DEFAULT 0,
  last_received_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- Every message that arrived and what was done with it. The Message-Id keeps a service that retries from making things twice.
CREATE TABLE mail_inbound (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  alias_id uuid NOT NULL,
  message_id text,
  from_email text NOT NULL,
  subject text,
  outcome text NOT NULL CHECK (outcome IN ('created', 'replied', 'ignored', 'failed')),
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, alias_id) REFERENCES mail_alias (tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX mail_inbound_message ON mail_inbound (alias_id, message_id) WHERE message_id IS NOT NULL;
CREATE INDEX mail_inbound_recent ON mail_inbound (tenant_id, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mail_alias', 'mail_inbound'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
