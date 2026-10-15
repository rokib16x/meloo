-- One bank line settled by several entries (a deposit slip that bundles many receipts): the first entry stays in matched_line_id,
-- the others are kept here. A ledger line can be used only once, here or there.
CREATE TABLE bank_match_extra (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  statement_line_id uuid NOT NULL,
  ledger_line_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, ledger_line_id),
  FOREIGN KEY (tenant_id, statement_line_id) REFERENCES bank_statement_line (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, ledger_line_id) REFERENCES move_line (tenant_id, id)
);
CREATE INDEX bank_match_extra_stmt ON bank_match_extra (tenant_id, statement_line_id);
ALTER TABLE bank_match_extra ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_match_extra FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bank_match_extra USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
