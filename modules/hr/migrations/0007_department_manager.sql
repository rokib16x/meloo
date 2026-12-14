-- A department can have a manager (one of its employees, or anyone in the company).
ALTER TABLE hr_department
  ADD COLUMN manager_id uuid,
  ADD FOREIGN KEY (tenant_id, manager_id) REFERENCES hr_employee (tenant_id, id) ON DELETE SET NULL (manager_id);
