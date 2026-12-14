-- The person who filed a return belongs to the same company (a plain key would skip the company check).
ALTER TABLE tax_return DROP CONSTRAINT tax_return_created_by_fkey;
ALTER TABLE tax_return ADD FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id);
