-- Bank reconciliation: statement lines from the bank, each matched to at most one ledger line on the bank account.
CREATE TABLE bank_statement_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  line_date date NOT NULL,
  description text NOT NULL DEFAULT '',
  reference text,
  -- Money in is positive, money out is negative (as the bank shows it).
  amount numeric(20, 2) NOT NULL CHECK (amount <> 0),
  -- Importing the same file twice adds nothing: identical lines inside one file are told apart by their position.
  dedupe_key text NOT NULL,
  matched_line_id uuid,
  matched_by uuid,
  matched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, account_id, dedupe_key),
  FOREIGN KEY (tenant_id, account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, matched_line_id) REFERENCES move_line (tenant_id, id),
  FOREIGN KEY (tenant_id, matched_by) REFERENCES app_user (tenant_id, id),
  CHECK ((matched_line_id IS NULL) = (matched_at IS NULL))
);
-- A ledger line can be matched only once.
CREATE UNIQUE INDEX bank_line_matched_once ON bank_statement_line (tenant_id, matched_line_id) WHERE matched_line_id IS NOT NULL;
CREATE INDEX bank_line_open ON bank_statement_line (tenant_id, account_id, line_date) WHERE matched_line_id IS NULL;
ALTER TABLE bank_statement_line ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_statement_line FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bank_statement_line USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
