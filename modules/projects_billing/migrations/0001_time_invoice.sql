-- Hours billed on an invoice. Deleting the draft invoice frees the hours; cancelling a posted one is handled by an event hook.
ALTER TABLE timesheet_line
  ADD FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id) ON DELETE SET NULL (invoice_id);
