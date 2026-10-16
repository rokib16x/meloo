-- Interview scorecards (one per interviewer per interview) and the offer made to an applicant.
CREATE TABLE rec_interview (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  applicant_id uuid NOT NULL,
  interviewer_id uuid NOT NULL,
  held_on date NOT NULL DEFAULT current_date,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  recommendation text NOT NULL CHECK (recommendation IN ('hire', 'maybe', 'no')),
  strengths text CHECK (strengths IS NULL OR length(strengths) <= 1000),
  concerns text CHECK (concerns IS NULL OR length(concerns) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, applicant_id) REFERENCES rec_applicant (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, interviewer_id) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX rec_interview_applicant ON rec_interview (tenant_id, applicant_id, held_on);
ALTER TABLE rec_interview ENABLE ROW LEVEL SECURITY;
ALTER TABLE rec_interview FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON rec_interview USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());

ALTER TABLE rec_applicant ADD COLUMN offered_salary numeric(14, 2) CHECK (offered_salary IS NULL OR offered_salary >= 0);
ALTER TABLE rec_applicant ADD COLUMN offer_state text CHECK (offer_state IS NULL OR offer_state IN ('draft', 'sent', 'accepted', 'declined'));
ALTER TABLE rec_applicant ADD COLUMN offer_on date;
ALTER TABLE rec_applicant ADD CONSTRAINT rec_applicant_offer CHECK ((offer_state IS NULL) = (offered_salary IS NULL));
