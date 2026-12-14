-- Loans: money borrowed and paid back in equal monthly instalments of principal and interest. The schedule is worked out
-- when the loan is confirmed; each instalment paid books principal off the loan account and interest to an expense.
CREATE TABLE loan (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 120),
  party_id uuid,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  -- Yearly interest rate in percent; 0 for an interest-free loan.
  rate numeric(7, 4) NOT NULL CHECK (rate >= 0 AND rate < 100),
  months int NOT NULL CHECK (months BETWEEN 1 AND 480),
  received_on date NOT NULL,
  first_due date NOT NULL CHECK (first_due > received_on),
  journal_id uuid NOT NULL,
  loan_account_id uuid NOT NULL,
  interest_account_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'running', 'closed')),
  -- The entry that booked the money received, when the loan was confirmed with it.
  receipt_move_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, journal_id) REFERENCES journal (tenant_id, id),
  FOREIGN KEY (tenant_id, loan_account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, interest_account_id) REFERENCES account (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, receipt_move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- The schedule, written once when the loan is confirmed.
CREATE TABLE loan_line (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  loan_id uuid NOT NULL,
  seq int NOT NULL CHECK (seq >= 1),
  due_date date NOT NULL,
  principal numeric(20, 2) NOT NULL CHECK (principal >= 0),
  interest numeric(20, 2) NOT NULL CHECK (interest >= 0),
  outstanding numeric(20, 2) NOT NULL CHECK (outstanding >= 0),
  PRIMARY KEY (loan_id, seq),
  FOREIGN KEY (tenant_id, loan_id) REFERENCES loan (tenant_id, id) ON DELETE CASCADE
);

-- Instalments paid, with their entry. The key makes paying one twice impossible.
CREATE TABLE loan_payment (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  loan_id uuid NOT NULL,
  seq int NOT NULL,
  move_id uuid NOT NULL,
  paid_by uuid NOT NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (loan_id, seq),
  FOREIGN KEY (loan_id, seq) REFERENCES loan_line (loan_id, seq),
  FOREIGN KEY (tenant_id, loan_id) REFERENCES loan (tenant_id, id),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, paid_by) REFERENCES app_user (tenant_id, id)
);

-- Account tags: labels on accounts (for example "Operating", "Financing", "Mushak box 3") to filter the chart and the trial balance.
CREATE TABLE account_tag (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 60),
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);
CREATE TABLE account_tag_link (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  account_id uuid NOT NULL,
  tag_id uuid NOT NULL,
  PRIMARY KEY (account_id, tag_id),
  FOREIGN KEY (tenant_id, account_id) REFERENCES account (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, tag_id) REFERENCES account_tag (tenant_id, id) ON DELETE CASCADE
);

-- Company accounting preferences that are not accounts: the last day of the fiscal year (30 June in Bangladesh).
CREATE TABLE accounting_company (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  fiscal_last_month int NOT NULL DEFAULT 12 CHECK (fiscal_last_month BETWEEN 1 AND 12),
  fiscal_last_day int NOT NULL DEFAULT 31 CHECK (fiscal_last_day BETWEEN 1 AND 31)
);

-- Entries an accountant has checked ("To review" lists the rest). Kept beside the entry, which stays frozen once posted.
CREATE TABLE move_review (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  move_id uuid NOT NULL PRIMARY KEY,
  reviewed_by uuid NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, reviewed_by) REFERENCES app_user (tenant_id, id)
);

-- Where a bank's printed cheque leaf puts things: offsets in millimetres for the date, payee, amount in words and
-- figures, so a cheque book from any bank lines up. Empty means the standard layout.
ALTER TABLE journal ADD COLUMN cheque_layout jsonb;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['loan', 'loan_line', 'loan_payment', 'account_tag', 'account_tag_link', 'accounting_company', 'move_review'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
