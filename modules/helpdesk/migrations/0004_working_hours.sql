-- Working hours: when the helpdesk is open. Promised times (service levels) count only these hours. With none set, the helpdesk counts round the clock as before.
CREATE TABLE helpdesk_hours (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  -- 0 is Sunday ... 6 is Saturday, as Postgres numbers them.
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  PRIMARY KEY (tenant_id, weekday, start_time),
  CHECK (end_time > start_time)
);
CREATE TABLE helpdesk_calendar (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  -- The clock the hours are kept on (an IANA name such as Asia/Dhaka).
  timezone text NOT NULL DEFAULT 'Asia/Dhaka'
);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['helpdesk_hours', 'helpdesk_calendar'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
