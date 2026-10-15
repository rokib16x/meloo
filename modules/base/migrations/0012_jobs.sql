-- Background jobs: a queue every module can use, and recurring schedules.
CREATE TABLE job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  run_at timestamptz NOT NULL DEFAULT now(),
  -- queued: waiting. running: a worker has it. done. dead: failed every attempt (retry it by hand once the cause is fixed).
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'dead')),
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  last_error text,
  locked_at timestamptz,
  finished_at timestamptz,
  -- Asking twice for the same thing queues it once (e.g. "snapshot 2026-10-15").
  unique_key text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX job_unique_key ON job (tenant_id, type, unique_key) WHERE unique_key IS NOT NULL;
CREATE INDEX job_due_idx ON job (tenant_id, run_at) WHERE status = 'queued';

CREATE TABLE job_schedule (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  type text NOT NULL,
  next_run_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, type)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['job', 'job_schedule'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
