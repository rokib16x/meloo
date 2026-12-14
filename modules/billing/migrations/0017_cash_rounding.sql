-- Cash rounding: customers who pay in cash can't pay paisa, so a company can round its invoice totals to a step (1.00,
-- 0.50, 5.00...). The difference is kept on the invoice and booked to the cash difference account when it is posted.
ALTER TABLE billing_company ADD COLUMN cash_rounding numeric(10, 2) CHECK (cash_rounding IS NULL OR cash_rounding > 0);
ALTER TABLE invoice ADD COLUMN rounding numeric(20, 2) NOT NULL DEFAULT 0;
