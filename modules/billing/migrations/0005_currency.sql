-- Documents in a foreign currency. Amounts stay in the document's own currency; the ledger gets them converted at the document's rate.
-- NULL currency means the company's base currency.
ALTER TABLE invoice ADD COLUMN currency text;
ALTER TABLE invoice ADD COLUMN fx_rate numeric(20, 8) NOT NULL DEFAULT 1 CHECK (fx_rate > 0);
ALTER TABLE invoice ADD FOREIGN KEY (tenant_id, currency) REFERENCES currency (tenant_id, code);
ALTER TABLE payment ADD COLUMN currency text;
ALTER TABLE payment ADD COLUMN fx_rate numeric(20, 8) NOT NULL DEFAULT 1 CHECK (fx_rate > 0);
ALTER TABLE payment ADD FOREIGN KEY (tenant_id, currency) REFERENCES currency (tenant_id, code);
-- The exchange gain or loss booked when a payment settled an invoice at a different rate.
ALTER TABLE invoice_allocation ADD COLUMN fx_move_id uuid;
ALTER TABLE invoice_allocation ADD FOREIGN KEY (tenant_id, fx_move_id) REFERENCES move (tenant_id, id);
