-- What is left on a credit note counts what it has already settled on the invoice it corrects (allocations where it is the
-- refund_id) as well as money paid back against it (allocations where it is the invoice_id). Before, a credit note applied in
-- full still showed as owed in aged balances, statements and the dashboard.
CREATE OR REPLACE VIEW invoice_due_open WITH (security_invoker = true) AS
WITH d AS (
  SELECT l.tenant_id, l.invoice_id, l.seq, l.due_date, l.amount FROM invoice_due_line l
  UNION ALL
  SELECT i.tenant_id, i.id, 1, i.due_date, i.total FROM invoice i WHERE NOT EXISTS (SELECT 1 FROM invoice_due_line l WHERE l.invoice_id = i.id)
), paid AS (
  SELECT doc_id AS invoice_id, sum(amount) AS paid FROM (
    SELECT invoice_id AS doc_id, amount FROM invoice_allocation
    UNION ALL
    SELECT refund_id, amount FROM invoice_allocation WHERE refund_id IS NOT NULL
  ) x GROUP BY doc_id
),
c AS (SELECT d.*, sum(d.amount) OVER (PARTITION BY d.invoice_id ORDER BY d.seq) AS cum FROM d)
SELECT c.tenant_id, c.invoice_id, c.seq, c.due_date, c.amount,
       GREATEST(LEAST(c.amount, c.cum - COALESCE(p.paid, 0)), 0)::numeric(20, 2) AS residual
  FROM c LEFT JOIN paid p ON p.invoice_id = c.invoice_id;
