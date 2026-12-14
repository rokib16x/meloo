-- Appointments, third pass: resources with capacity, date-limited and custom-slot schedules, shared links (with a preselected person,
-- or one-off links made from a few chosen times), guests, reminders, ratings, leads in the CRM, and bookings made by staff.

-- Things booked instead of a person: a table, a court, a room. Capacity is how many people it takes at once.
CREATE TABLE appt_resource (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 100),
  capacity integer NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX appt_resource_name ON appt_resource (tenant_id, lower(name));

CREATE TABLE appt_type_resource (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  type_id uuid NOT NULL,
  resource_id uuid NOT NULL,
  PRIMARY KEY (type_id, resource_id),
  FOREIGN KEY (tenant_id, type_id) REFERENCES appt_type (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, resource_id) REFERENCES appt_resource (tenant_id, id)
);

ALTER TABLE appt_type
  -- weekly: the weekly hours, optionally only between two dates; custom: only the times listed in appt_slot.
  ADD COLUMN schedule text NOT NULL DEFAULT 'weekly' CHECK (schedule IN ('weekly', 'custom')),
  ADD COLUMN date_from date,
  ADD COLUMN date_to date,
  -- staff: a person takes it; resources: a resource is booked (the kind's first person is the contact).
  ADD COLUMN book_on text NOT NULL DEFAULT 'staff' CHECK (book_on IN ('staff', 'resources')),
  -- Resources only: several bookings share a resource until its capacity is used, each for the number of people given.
  ADD COLUMN manage_capacity boolean NOT NULL DEFAULT false,
  -- Resources with capacity: bookings wait for confirmation once this share of the resource is taken.
  ADD COLUMN confirm_over_pct smallint CHECK (confirm_over_pct IS NULL OR confirm_over_pct BETWEEN 1 AND 100),
  ADD COLUMN max_guests smallint NOT NULL DEFAULT 0 CHECK (max_guests BETWEEN 0 AND 10),
  -- Email a reminder this many hours before (null: none).
  ADD COLUMN reminder_hours smallint CHECK (reminder_hours IS NULL OR reminder_hours BETWEEN 1 AND 168),
  ADD COLUMN ask_rating boolean NOT NULL DEFAULT false,
  ADD COLUMN create_lead boolean NOT NULL DEFAULT false,
  -- A link made from a few chosen times and sent to someone: kept off the board, listed under shared links.
  ADD COLUMN one_off boolean NOT NULL DEFAULT false,
  ADD COLUMN created_by uuid,
  ADD CONSTRAINT appt_type_dates CHECK (date_to IS NULL OR date_from IS NULL OR date_to >= date_from),
  ADD CONSTRAINT appt_type_created_by_fk FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id);

-- The times a custom-schedule kind offers, each with its own length.
CREATE TABLE appt_slot (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  type_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  PRIMARY KEY (type_id, starts_at),
  CHECK (ends_at > starts_at),
  FOREIGN KEY (tenant_id, type_id) REFERENCES appt_type (tenant_id, id) ON DELETE CASCADE
);

-- A link someone shares: a kind with one person preselected. Bookings made through it remember it.
CREATE TABLE appt_link (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[a-z0-9]{8,16}$'),
  type_id uuid NOT NULL,
  staff_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  FOREIGN KEY (tenant_id, type_id) REFERENCES appt_type (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, staff_id) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

ALTER TABLE appt_booking
  ADD COLUMN resource_id uuid,
  ADD COLUMN seats integer NOT NULL DEFAULT 1 CHECK (seats BETWEEN 1 AND 1000),
  ADD COLUMN guests text[] NOT NULL DEFAULT '{}' CHECK (cardinality(guests) <= 10),
  ADD COLUMN link_id uuid,
  -- The member of staff who booked it for the customer (null when the customer booked online).
  ADD COLUMN booked_by uuid,
  ADD COLUMN reminded_at timestamptz,
  ADD COLUMN rating smallint CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  ADD COLUMN rating_note text CHECK (rating_note IS NULL OR length(rating_note) <= 1000),
  ADD COLUMN rated_at timestamptz,
  ADD COLUMN rating_sent_at timestamptz,
  -- The rating link's secret is made when the request is mailed; only its hash is kept.
  ADD COLUMN rating_token_hash text UNIQUE,
  ADD CONSTRAINT appt_booking_resource_fk FOREIGN KEY (tenant_id, resource_id) REFERENCES appt_resource (tenant_id, id),
  ADD CONSTRAINT appt_booking_link_fk FOREIGN KEY (tenant_id, link_id) REFERENCES appt_link (tenant_id, id) ON DELETE SET NULL (link_id),
  ADD CONSTRAINT appt_booking_booked_by_fk FOREIGN KEY (tenant_id, booked_by) REFERENCES app_user (tenant_id, id);

-- A person still can't be booked twice at one moment; resource bookings share a resource up to its capacity (checked under the booking lock).
DROP INDEX appt_booking_slot;
CREATE UNIQUE INDEX appt_booking_slot ON appt_booking (staff_id, starts_at) WHERE status <> 'cancelled' AND resource_id IS NULL;
CREATE INDEX appt_booking_resource ON appt_booking (tenant_id, resource_id, starts_at) WHERE resource_id IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['appt_resource', 'appt_type_resource', 'appt_slot', 'appt_link'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
