-- Quality: what to check on goods, and the results. A check is made for a document (a goods receipt) and can hold it back until it is done.
CREATE TABLE q_point (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  -- A product, a category, or neither (everything received).
  product_id uuid,
  category_id uuid,
  -- pass_fail: the checker says yes or no. measure: the checker enters a reading and it is judged against the limits.
  kind text NOT NULL DEFAULT 'pass_fail' CHECK (kind IN ('pass_fail', 'measure')),
  norm_min numeric(14, 4),
  norm_max numeric(14, 4),
  unit text,
  instructions text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  CHECK (product_id IS NULL OR category_id IS NULL),
  CHECK (kind <> 'measure' OR norm_min IS NOT NULL OR norm_max IS NOT NULL),
  CHECK (norm_min IS NULL OR norm_max IS NULL OR norm_min <= norm_max),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES product_category (tenant_id, id)
);

CREATE TABLE q_check (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  point_id uuid NOT NULL,
  product_id uuid NOT NULL,
  -- What it was made for, for example a goods receipt.
  ref_type text NOT NULL,
  ref_id uuid NOT NULL,
  ref_label text,
  state text NOT NULL DEFAULT 'todo' CHECK (state IN ('todo', 'pass', 'fail')),
  measured numeric(14, 4),
  note text,
  -- A failed check does not hold the document back once a manager has accepted the goods anyway.
  accepted boolean NOT NULL DEFAULT false,
  accepted_by uuid,
  checked_by uuid,
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, point_id, ref_type, ref_id, product_id),
  CHECK (state = 'todo' OR checked_at IS NOT NULL),
  CHECK (NOT accepted OR state = 'fail'),
  FOREIGN KEY (tenant_id, point_id) REFERENCES q_point (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, accepted_by) REFERENCES app_user (tenant_id, id),
  FOREIGN KEY (tenant_id, checked_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX q_check_ref ON q_check (tenant_id, ref_type, ref_id);
CREATE INDEX q_check_todo ON q_check (tenant_id, state) WHERE state <> 'pass';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['q_point', 'q_check'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
