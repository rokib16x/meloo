-- Events: something people can register for (a workshop, an open day) through a public link, with a ticket code for check-in at the door.
CREATE TABLE ev_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 160),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  location text CHECK (location IS NULL OR length(location) <= 200),
  description text CHECK (description IS NULL OR length(description) <= 4000),
  -- Empty means no limit.
  capacity integer CHECK (capacity IS NULL OR capacity > 0),
  registration_open boolean NOT NULL DEFAULT false,
  public_token text NOT NULL UNIQUE,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (ends_at >= starts_at),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE ev_registration (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  email text NOT NULL CHECK (email = lower(btrim(email)) AND email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' AND length(email) <= 200),
  ticket_code text NOT NULL,
  status text NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'attended', 'cancelled')),
  registered_at timestamptz NOT NULL DEFAULT now(),
  checked_in_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (event_id, ticket_code),
  FOREIGN KEY (tenant_id, event_id) REFERENCES ev_event (tenant_id, id) ON DELETE CASCADE
);
-- One live registration per address and event; a cancelled one can register again.
CREATE UNIQUE INDEX ev_registration_email ON ev_registration (event_id, email) WHERE status <> 'cancelled';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ev_event', 'ev_registration'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
