-- Appointments, second pass: several staff per kind (assigned automatically or chosen by the visitor), questions asked when booking,
-- introduction and confirmation messages, a cancellation window, bookings that wait for confirmation, and company closing days.

ALTER TABLE appt_type
  ADD COLUMN intro text CHECK (intro IS NULL OR length(intro) <= 2000),
  ADD COLUMN confirmation text CHECK (confirmation IS NULL OR length(confirmation) <= 2000),
  -- Visitors may cancel online until this many hours before the start.
  ADD COLUMN min_cancel_hours integer NOT NULL DEFAULT 1 CHECK (min_cancel_hours BETWEEN 0 AND 720),
  -- auto: the free person with the fewest bookings that day takes it; visitor: the visitor picks a person (or "anyone").
  ADD COLUMN assign text NOT NULL DEFAULT 'auto' CHECK (assign IN ('auto', 'visitor')),
  -- Off: new bookings wait for staff to confirm them (they still hold the time).
  ADD COLUMN auto_confirm boolean NOT NULL DEFAULT true;

-- Who takes a kind of appointment. appt_type.staff_id stays as the first of them.
CREATE TABLE appt_type_staff (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  type_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (type_id, user_id),
  FOREIGN KEY (tenant_id, type_id) REFERENCES appt_type (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE
);
INSERT INTO appt_type_staff (tenant_id, type_id, user_id) SELECT tenant_id, id, staff_id FROM appt_type;

-- The person a booking is with, kept on the booking so changing a kind's staff never moves existing appointments.
ALTER TABLE appt_booking ADD COLUMN staff_id uuid;
UPDATE appt_booking b SET staff_id = t.staff_id FROM appt_type t WHERE t.id = b.type_id;
ALTER TABLE appt_booking ALTER COLUMN staff_id SET NOT NULL;
ALTER TABLE appt_booking ADD CONSTRAINT appt_booking_staff_fk FOREIGN KEY (tenant_id, staff_id) REFERENCES app_user (tenant_id, id);

ALTER TABLE appt_booking DROP CONSTRAINT appt_booking_status_check;
ALTER TABLE appt_booking ADD CONSTRAINT appt_booking_status_check CHECK (status IN ('pending', 'confirmed', 'cancelled'));
ALTER TABLE appt_booking ADD COLUMN confirmed_at timestamptz;
-- The visitor's answers, kept as asked at the time: [{"question": "...", "answer": "..."}].
ALTER TABLE appt_booking ADD COLUMN answers jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(answers) = 'array');

-- One person can't have two bookings starting at the same moment (pending ones hold the time too).
DROP INDEX appt_booking_slot;
CREATE UNIQUE INDEX appt_booking_slot ON appt_booking (staff_id, starts_at) WHERE status <> 'cancelled';

CREATE TABLE appt_question (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  type_id uuid NOT NULL,
  seq integer NOT NULL DEFAULT 0,
  label text NOT NULL CHECK (btrim(label) <> '' AND length(label) <= 200),
  kind text NOT NULL CHECK (kind IN ('char', 'text', 'phone', 'select', 'radio', 'checkbox')),
  -- The choices for select, radio and checkbox questions.
  options text[] NOT NULL DEFAULT '{}' CHECK (cardinality(options) <= 30),
  required boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, id),
  CHECK (kind IN ('char', 'text', 'phone') OR cardinality(options) > 0),
  FOREIGN KEY (tenant_id, type_id) REFERENCES appt_type (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX appt_question_type ON appt_question (tenant_id, type_id, seq);

-- Days the company takes no appointments (holidays, a closed office), for every kind.
CREATE TABLE appt_closing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  date_from date NOT NULL,
  date_to date NOT NULL,
  reason text NOT NULL CHECK (btrim(reason) <> '' AND length(reason) <= 200),
  UNIQUE (tenant_id, id),
  CHECK (date_to >= date_from)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['appt_type_staff', 'appt_question', 'appt_closing'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
