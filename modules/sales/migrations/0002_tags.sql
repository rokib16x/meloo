-- Analytic tags on the whole order ({dimension id: value id}), carried to invoices and cost-of-sales entries.
ALTER TABLE sales_order ADD COLUMN tags jsonb NOT NULL DEFAULT '{}';
