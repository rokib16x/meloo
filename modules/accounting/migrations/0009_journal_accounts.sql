-- A bank or cash journal can post to its own account (two banks, petty cash per branch) and carry the bank account number.
-- Left empty, the company-wide bank or cash account from the settings is used, as before.
ALTER TABLE journal ADD COLUMN default_account_id uuid;
ALTER TABLE journal ADD COLUMN bank_account text;
ALTER TABLE journal ADD FOREIGN KEY (tenant_id, default_account_id) REFERENCES account (tenant_id, id);
