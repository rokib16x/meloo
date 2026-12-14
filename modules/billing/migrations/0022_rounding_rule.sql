-- How cash rounding rounds (to the nearest step, always up, or always down), and an invoice can opt out of it
-- (a customer paying by bank transfer pays the exact amount).
ALTER TABLE billing_company ADD COLUMN cash_rounding_rule text NOT NULL DEFAULT 'half_up' CHECK (cash_rounding_rule IN ('half_up', 'up', 'down'));
ALTER TABLE invoice ADD COLUMN no_rounding boolean NOT NULL DEFAULT false;
