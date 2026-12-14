-- A document's costs or income shared across several tags of one category (a bill for rent split 60/40 between two
-- business lines): {dimension id: [{"valueId": uuid, "share": "60"}...]}. Applied when the document is posted to its
-- income and expense lines that have no tag of their own in that category.
ALTER TABLE invoice ADD COLUMN split jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(split) = 'object');
