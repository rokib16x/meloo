-- Calendar: meetings with attendees. Shared events are visible to everyone with the app; private ones to the organiser and the people invited.
CREATE TABLE cal_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 160),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  all_day boolean NOT NULL DEFAULT false,
  location text CHECK (location IS NULL OR length(location) <= 200),
  description text CHECK (description IS NULL OR length(description) <= 2000),
  organizer_id uuid NOT NULL,
  visibility text NOT NULL DEFAULT 'everyone' CHECK (visibility IN ('everyone', 'private')),
  -- A record this meeting is about (a lead, a ticket), when it was made from one.
  entity text,
  record_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (ends_at >= starts_at),
  CHECK ((entity IS NULL) = (record_id IS NULL)),
  FOREIGN KEY (tenant_id, organizer_id) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX cal_event_time ON cal_event (tenant_id, starts_at);

CREATE TABLE cal_attendee (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  user_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'accepted', 'declined', 'tentative')),
  PRIMARY KEY (event_id, user_id),
  UNIQUE (tenant_id, event_id, user_id),
  FOREIGN KEY (tenant_id, event_id) REFERENCES cal_event (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX cal_attendee_user ON cal_attendee (tenant_id, user_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cal_event', 'cal_attendee'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
