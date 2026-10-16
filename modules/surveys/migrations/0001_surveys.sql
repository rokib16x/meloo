-- Surveys: questions of a few kinds, answered through a public link or by colleagues, with the results added up.
CREATE TABLE svy_survey (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (btrim(title) <> '' AND length(title) <= 160),
  description text CHECK (description IS NULL OR length(description) <= 2000),
  is_open boolean NOT NULL DEFAULT false,
  -- The secret part of the public link.
  public_token text NOT NULL UNIQUE,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE svy_question (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  survey_id uuid NOT NULL,
  seq integer NOT NULL,
  text text NOT NULL CHECK (btrim(text) <> '' AND length(text) <= 300),
  kind text NOT NULL CHECK (kind IN ('text', 'choice', 'multi', 'rating')),
  options text[] NOT NULL DEFAULT '{}',
  required boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, id),
  UNIQUE (survey_id, seq),
  CHECK (kind NOT IN ('choice', 'multi') OR cardinality(options) >= 2),
  FOREIGN KEY (tenant_id, survey_id) REFERENCES svy_survey (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE svy_response (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  survey_id uuid NOT NULL,
  respondent text CHECK (respondent IS NULL OR length(respondent) <= 120),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, survey_id) REFERENCES svy_survey (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX svy_response_survey ON svy_response (tenant_id, survey_id, submitted_at DESC);

CREATE TABLE svy_answer (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  response_id uuid NOT NULL,
  question_id uuid NOT NULL,
  -- Text, the chosen option, the options joined by a newline for a multiple choice, or the rating.
  value text NOT NULL CHECK (length(value) <= 2000),
  PRIMARY KEY (response_id, question_id),
  FOREIGN KEY (tenant_id, response_id) REFERENCES svy_response (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, question_id) REFERENCES svy_question (tenant_id, id) ON DELETE CASCADE
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['svy_survey', 'svy_question', 'svy_response', 'svy_answer'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
