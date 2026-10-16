-- Spending rules per kind of expense, checked when a claim is sent. Empty means no limit.
ALTER TABLE expense_category ADD COLUMN max_per_claim numeric(20, 2) CHECK (max_per_claim IS NULL OR max_per_claim > 0);
ALTER TABLE expense_category ADD COLUMN max_per_month numeric(20, 2) CHECK (max_per_month IS NULL OR max_per_month > 0);
-- A receipt is asked for only above this amount. Empty means a receipt is always asked for (as before).
ALTER TABLE expense_category ADD COLUMN receipt_over numeric(20, 2) CHECK (receipt_over IS NULL OR receipt_over >= 0);
