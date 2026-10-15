-- Extension data on a sale line, set by packs: which batch was picked, which prescription line was dispensed against.
ALTER TABLE pos_line ADD COLUMN extra jsonb NOT NULL DEFAULT '{}';
