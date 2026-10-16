-- Payment terms with instalments ("30% now, 70% in 30 days") and an early-payment discount ("2% off if paid within 10 days").
ALTER TABLE payment_term
  ADD COLUMN discount_pct numeric(7, 4) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  ADD COLUMN discount_days int NOT NULL DEFAULT 0 CHECK (discount_days BETWEEN 0 AND 365);

-- Instalment lines of a term. A term with no lines is the old kind: everything due after `days`.
CREATE TABLE payment_term_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  term_id uuid NOT NULL,
  seq int NOT NULL,
  pct numeric(7, 4) NOT NULL CHECK (pct > 0 AND pct <= 100),
  days int NOT NULL CHECK (days BETWEEN 0 AND 730),
  UNIQUE (term_id, seq),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, term_id) REFERENCES payment_term (tenant_id, id) ON DELETE CASCADE
);

-- What an invoice was issued under, kept on the invoice so later changes to the term do not rewrite history.
ALTER TABLE invoice
  ADD COLUMN term_id uuid,
  ADD COLUMN discount_pct numeric(7, 4) NOT NULL DEFAULT 0,
  ADD COLUMN discount_until date,
  ADD FOREIGN KEY (tenant_id, term_id) REFERENCES payment_term (tenant_id, id);

-- The due dates of an invoice with instalments, made when it is posted. The last one takes the rounding remainder.
CREATE TABLE invoice_due_line (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL,
  seq int NOT NULL,
  due_date date NOT NULL,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (invoice_id, seq),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id) ON DELETE CASCADE
);

-- One early-payment discount per invoice, taken as a credit note.
CREATE TABLE invoice_discount_taken (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL PRIMARY KEY,
  credit_note_id uuid NOT NULL,
  amount numeric(20, 2) NOT NULL,
  taken_on date NOT NULL DEFAULT current_date,
  taken_by uuid NOT NULL,
  UNIQUE (tenant_id, invoice_id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, credit_note_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, taken_by) REFERENCES app_user (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['payment_term_line', 'invoice_due_line', 'invoice_discount_taken'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;

-- Each due date of an invoice with what is still unpaid against it. Payments settle the earliest due dates first.
-- An invoice without instalments counts as one due date for its whole total. Runs with the caller's rights, so row-level security applies.
CREATE VIEW invoice_due_open WITH (security_invoker = true) AS
WITH d AS (
  SELECT l.tenant_id, l.invoice_id, l.seq, l.due_date, l.amount FROM invoice_due_line l
  UNION ALL
  SELECT i.tenant_id, i.id, 1, i.due_date, i.total FROM invoice i WHERE NOT EXISTS (SELECT 1 FROM invoice_due_line l WHERE l.invoice_id = i.id)
), paid AS (SELECT invoice_id, sum(amount) AS paid FROM invoice_allocation GROUP BY invoice_id),
c AS (SELECT d.*, sum(d.amount) OVER (PARTITION BY d.invoice_id ORDER BY d.seq) AS cum FROM d)
SELECT c.tenant_id, c.invoice_id, c.seq, c.due_date, c.amount,
       GREATEST(LEAST(c.amount, c.cum - COALESCE(p.paid, 0)), 0)::numeric(20, 2) AS residual
  FROM c LEFT JOIN paid p ON p.invoice_id = c.invoice_id;
