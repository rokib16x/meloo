-- Appointments: a kind of appointment people can book on a public page, with the weekly hours when its staff member takes them.
-- A booking is also a meeting on that person's calendar, so being busy there blocks the slot here and the other way round.
CREATE TABLE appt_type (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 100),
  -- The last part of the booking address: /book/<company>/<slug>.
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,60}$'),
  description text CHECK (description IS NULL OR length(description) <= 1000),
  location text CHECK (location IS NULL OR length(location) <= 200),
  staff_id uuid NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
  buffer_minutes integer NOT NULL DEFAULT 0 CHECK (buffer_minutes BETWEEN 0 AND 240),
  -- How soon before it starts the last booking may be made, and how far ahead the first may be.
  min_notice_hours integer NOT NULL DEFAULT 4 CHECK (min_notice_hours BETWEEN 0 AND 720),
  max_days_ahead integer NOT NULL DEFAULT 30 CHECK (max_days_ahead BETWEEN 1 AND 365),
  -- The clock the weekly hours are kept on (an IANA name such as Asia/Dhaka).
  timezone text NOT NULL DEFAULT 'Asia/Dhaka',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, slug),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE appt_hours (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  type_id uuid NOT NULL,
  -- 0 is Sunday ... 6 is Saturday, as Postgres numbers them.
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  PRIMARY KEY (type_id, weekday, start_time),
  CHECK (end_time > start_time),
  FOREIGN KEY (tenant_id, type_id) REFERENCES appt_type (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE appt_booking (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  type_id uuid NOT NULL,
  -- The meeting made on the staff member's calendar. Gone when the booking is cancelled.
  event_id uuid,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  email text NOT NULL CHECK (length(email) <= 200),
  phone text CHECK (phone IS NULL OR length(phone) <= 40),
  note text CHECK (note IS NULL OR length(note) <= 1000),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled')),
  -- The visitor's cancel link: only a hash of its secret part is kept.
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  UNIQUE (tenant_id, id),
  CHECK (ends_at > starts_at),
  FOREIGN KEY (tenant_id, type_id) REFERENCES appt_type (tenant_id, id),
  FOREIGN KEY (tenant_id, event_id) REFERENCES cal_event (tenant_id, id) ON DELETE SET NULL (event_id)
);
CREATE INDEX appt_booking_type ON appt_booking (tenant_id, type_id, starts_at);
-- Two confirmed bookings of one kind can never start at the same moment.
CREATE UNIQUE INDEX appt_booking_slot ON appt_booking (type_id, starts_at) WHERE status = 'confirmed';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['appt_type', 'appt_hours', 'appt_booking'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
