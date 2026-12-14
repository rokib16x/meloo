-- loan_payment pointed at its schedule line without tenant_id; foreign key checks bypass row-level security,
-- so the link must carry the company too.
ALTER TABLE loan_line ADD CONSTRAINT loan_line_tenant_key UNIQUE (tenant_id, loan_id, seq);
ALTER TABLE loan_payment DROP CONSTRAINT loan_payment_loan_id_seq_fkey;
ALTER TABLE loan_payment ADD CONSTRAINT loan_payment_line_fkey FOREIGN KEY (tenant_id, loan_id, seq) REFERENCES loan_line (tenant_id, loan_id, seq);
