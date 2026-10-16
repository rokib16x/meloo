-- Discuss: a place for the team to talk. Channels anyone can join, private channels for invited people, and direct messages between two people.
CREATE TABLE disc_channel (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('channel', 'direct')),
  -- A channel has a name; a direct conversation takes its name from the other person.
  name text CHECK (name IS NULL OR (btrim(name) <> '' AND length(name) <= 60)),
  -- A private channel is seen only by its members. A direct conversation is always private.
  is_private boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK ((kind = 'channel') = (name IS NOT NULL)),
  CHECK (kind = 'channel' OR is_private),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE UNIQUE INDEX disc_channel_name ON disc_channel (tenant_id, lower(name)) WHERE kind = 'channel';

CREATE TABLE disc_member (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL,
  user_id uuid NOT NULL,
  -- Everything posted before this moment has been seen.
  last_read_at timestamptz NOT NULL DEFAULT now(),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, user_id),
  FOREIGN KEY (tenant_id, channel_id) REFERENCES disc_channel (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX disc_member_user ON disc_member (tenant_id, user_id);

CREATE TABLE disc_message (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL,
  author_id uuid NOT NULL,
  body text NOT NULL CHECK (btrim(body) <> '' AND length(body) <= 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, channel_id) REFERENCES disc_channel (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, author_id) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX disc_message_channel ON disc_message (channel_id, created_at DESC);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['disc_channel', 'disc_member', 'disc_message'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
