-- Where the goods go when it isn't the customer's own address, and the trade terms (Incoterms 2020) of an export or import:
-- who pays freight and insurance and where the risk passes.
ALTER TABLE invoice ADD COLUMN delivery_address text CHECK (delivery_address IS NULL OR length(delivery_address) <= 300);
ALTER TABLE invoice ADD COLUMN incoterm text CHECK (incoterm IS NULL OR incoterm IN ('EXW', 'FCA', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP', 'FAS', 'FOB', 'CFR', 'CIF'));
ALTER TABLE invoice ADD COLUMN incoterm_place text CHECK (incoterm_place IS NULL OR length(incoterm_place) <= 100);
