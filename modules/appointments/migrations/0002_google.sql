-- Google Calendar: a staff member connects their own Google account. Bookings are written to it (with a Meet link when the kind asks for one), and what is
-- already in it blocks slots. Only an encrypted refresh token is kept.
CREATE TABLE appt_google (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  email text,
  refresh_token_enc text NOT NULL,
  calendar_id text NOT NULL DEFAULT 'primary',
  connected_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE appt_google ENABLE ROW LEVEL SECURITY;
ALTER TABLE appt_google FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON appt_google USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

ALTER TABLE appt_type ADD COLUMN add_meet boolean NOT NULL DEFAULT false;
ALTER TABLE appt_booking ADD COLUMN google_event_id text;
ALTER TABLE appt_booking ADD COLUMN meet_url text;
