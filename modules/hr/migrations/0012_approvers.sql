-- Who decides this person's time off and expense claims, when it should not be their manager. Empty means the manager.
ALTER TABLE hr_employee
  ADD COLUMN leave_approver_id uuid,
  ADD COLUMN expense_approver_id uuid,
  ADD FOREIGN KEY (tenant_id, leave_approver_id) REFERENCES hr_employee (tenant_id, id) ON DELETE SET NULL (leave_approver_id),
  ADD FOREIGN KEY (tenant_id, expense_approver_id) REFERENCES hr_employee (tenant_id, id) ON DELETE SET NULL (expense_approver_id);
