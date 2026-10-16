-- Email marketing: lists of subscribers, campaigns sent to a list, who opened, who unsubscribed.
CREATE TABLE mm_list (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);

CREATE TABLE mm_subscriber (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  list_id uuid NOT NULL,
  email text NOT NULL CHECK (email = lower(btrim(email)) AND email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' AND length(email) <= 200),
  name text CHECK (name IS NULL OR length(name) <= 120),
  unsubscribed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (list_id, email),
  FOREIGN KEY (tenant_id, list_id) REFERENCES mm_list (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE mm_campaign (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  subject text NOT NULL CHECK (btrim(subject) <> '' AND length(subject) <= 200),
  -- Plain text; {name} is replaced by the subscriber's name.
  body text NOT NULL CHECK (btrim(body) <> '' AND length(body) <= 20000),
  list_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent')),
  sent_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
  FOREIGN KEY (tenant_id, list_id) REFERENCES mm_list (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- One row per message sent; the token is what the open pixel and the unsubscribe link carry.
CREATE TABLE mm_delivery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  campaign_id uuid NOT NULL,
  subscriber_id uuid NOT NULL,
  token text NOT NULL UNIQUE,
  opened_at timestamptz,
  UNIQUE (campaign_id, subscriber_id),
  FOREIGN KEY (tenant_id, campaign_id) REFERENCES mm_campaign (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, subscriber_id) REFERENCES mm_subscriber (tenant_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mm_list', 'mm_subscriber', 'mm_campaign', 'mm_delivery'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
