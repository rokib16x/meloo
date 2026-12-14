-- A fuller employee profile: photo, job title, work mobile and location, tags, and the personal details HR keeps.
ALTER TABLE hr_employee
  ADD COLUMN job_title text CHECK (job_title IS NULL OR length(job_title) <= 120),
  ADD COLUMN work_mobile text CHECK (work_mobile IS NULL OR length(work_mobile) <= 40),
  ADD COLUMN work_location text CHECK (work_location IS NULL OR length(work_location) <= 120),
  ADD COLUMN tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 10),
  -- A small picture kept as a data URI (the form shrinks it before it is sent).
  ADD COLUMN photo text CHECK (photo IS NULL OR (photo LIKE 'data:image/%' AND length(photo) <= 150000));

ALTER TABLE hr_employee_private
  ADD COLUMN legal_name text,
  ADD COLUMN place_of_birth text,
  ADD COLUMN gender text CHECK (gender IS NULL OR gender IN ('male', 'female', 'other')),
  ADD COLUMN nationality text,
  ADD COLUMN marital_status text CHECK (marital_status IS NULL OR marital_status IN ('single', 'married', 'cohabitant', 'widower', 'divorced')),
  ADD COLUMN children smallint CHECK (children IS NULL OR (children >= 0 AND children <= 30)),
  ADD COLUMN certificate_level text,
  ADD COLUMN field_of_study text,
  ADD COLUMN passport_no text,
  ADD COLUMN visa_no text,
  ADD COLUMN work_permit_no text,
  ADD COLUMN home_work_distance numeric(6, 1) CHECK (home_work_distance IS NULL OR home_work_distance >= 0);
