-- Reasons a person can pick when refusing an applicant ("Job already filled", "Refused by applicant: salary").
CREATE TABLE rec_refuse_reason (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  seq int NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name),
  UNIQUE (tenant_id, id)
);
ALTER TABLE rec_refuse_reason ENABLE ROW LEVEL SECURITY;
ALTER TABLE rec_refuse_reason FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON rec_refuse_reason USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- A recruiter's favourite job positions, shown first on the board.
CREATE TABLE rec_favorite (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  opening_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, user_id, opening_id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app_user (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, opening_id) REFERENCES rec_opening (tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE rec_favorite ENABLE ROW LEVEL SECURITY;
ALTER TABLE rec_favorite FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON rec_favorite USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

-- Job positions: published on the careers page, tags, and the salary range offered.
ALTER TABLE rec_opening ADD COLUMN is_published boolean NOT NULL DEFAULT false;
ALTER TABLE rec_opening ADD COLUMN tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE rec_opening ADD COLUMN salary_min numeric(14, 2) CHECK (salary_min IS NULL OR salary_min >= 0);
ALTER TABLE rec_opening ADD COLUMN salary_max numeric(14, 2) CHECK (salary_max IS NULL OR salary_max >= 0);
ALTER TABLE rec_opening ADD CONSTRAINT rec_opening_salary_range CHECK (salary_min IS NULL OR salary_max IS NULL OR salary_max >= salary_min);

-- Applicants: the card's state dot (in progress, ready for the next stage, waiting, blocked), their own recruiter, tags, more details,
-- when they reached the stage they are in (how long they have been waiting), and a reason picked from the list when refused.
ALTER TABLE rec_applicant ADD COLUMN kanban_state text NOT NULL DEFAULT 'normal' CHECK (kanban_state IN ('normal', 'done', 'waiting', 'blocked'));
ALTER TABLE rec_applicant ADD COLUMN recruiter_id uuid;
ALTER TABLE rec_applicant ADD CONSTRAINT rec_applicant_recruiter_fk FOREIGN KEY (tenant_id, recruiter_id) REFERENCES app_user (tenant_id, id) ON DELETE SET NULL (recruiter_id);
ALTER TABLE rec_applicant ADD COLUMN tags text[] NOT NULL DEFAULT '{}';
ALTER TABLE rec_applicant ADD COLUMN linkedin text;
ALTER TABLE rec_applicant ADD COLUMN availability date;
ALTER TABLE rec_applicant ADD COLUMN proposed_salary numeric(14, 2) CHECK (proposed_salary IS NULL OR proposed_salary >= 0);
ALTER TABLE rec_applicant ADD COLUMN degree text;
ALTER TABLE rec_applicant ADD COLUMN stage_since timestamptz NOT NULL DEFAULT now();
ALTER TABLE rec_applicant ADD COLUMN refuse_reason_id uuid;
ALTER TABLE rec_applicant ADD CONSTRAINT rec_applicant_refuse_reason_fk FOREIGN KEY (tenant_id, refuse_reason_id) REFERENCES rec_refuse_reason (tenant_id, id);
UPDATE rec_applicant SET stage_since = updated_at;
-- Existing applicants follow their position's recruiter, as before.
UPDATE rec_applicant a SET recruiter_id = o.recruiter_id FROM rec_opening o WHERE o.id = a.opening_id AND a.recruiter_id IS NULL;
