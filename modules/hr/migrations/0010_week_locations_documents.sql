-- Where a person works on each weekday (office, home, a branch), and the dates their papers run out.
ALTER TABLE hr_employee
  ADD COLUMN loc_mon uuid, ADD COLUMN loc_tue uuid, ADD COLUMN loc_wed uuid, ADD COLUMN loc_thu uuid,
  ADD COLUMN loc_fri uuid, ADD COLUMN loc_sat uuid, ADD COLUMN loc_sun uuid,
  ADD FOREIGN KEY (tenant_id, loc_mon) REFERENCES hr_work_location (tenant_id, id) ON DELETE SET NULL (loc_mon),
  ADD FOREIGN KEY (tenant_id, loc_tue) REFERENCES hr_work_location (tenant_id, id) ON DELETE SET NULL (loc_tue),
  ADD FOREIGN KEY (tenant_id, loc_wed) REFERENCES hr_work_location (tenant_id, id) ON DELETE SET NULL (loc_wed),
  ADD FOREIGN KEY (tenant_id, loc_thu) REFERENCES hr_work_location (tenant_id, id) ON DELETE SET NULL (loc_thu),
  ADD FOREIGN KEY (tenant_id, loc_fri) REFERENCES hr_work_location (tenant_id, id) ON DELETE SET NULL (loc_fri),
  ADD FOREIGN KEY (tenant_id, loc_sat) REFERENCES hr_work_location (tenant_id, id) ON DELETE SET NULL (loc_sat),
  ADD FOREIGN KEY (tenant_id, loc_sun) REFERENCES hr_work_location (tenant_id, id) ON DELETE SET NULL (loc_sun);

ALTER TABLE hr_employee_private
  ADD COLUMN passport_expiry date,
  ADD COLUMN visa_expiry date,
  ADD COLUMN work_permit_expiry date,
  ADD COLUMN country_of_birth text CHECK (country_of_birth IS NULL OR length(country_of_birth) <= 80),
  ADD COLUMN spouse_name text CHECK (spouse_name IS NULL OR length(spouse_name) <= 160),
  ADD COLUMN spouse_birthday date,
  ADD COLUMN disabled boolean NOT NULL DEFAULT false,
  -- When true, colleagues see the birthday (day and month) on the person's card.
  ADD COLUMN birthday_public boolean NOT NULL DEFAULT false;
