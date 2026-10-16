-- More things a rule can do: set a field on the record, send an email, or notify a webhook.
ALTER TABLE automation_rule ADD COLUMN table_name text CHECK (table_name IS NULL OR table_name ~ '^[a-z][a-z0-9_]*$');
ALTER TABLE automation_rule ADD COLUMN subject text CHECK (subject IS NULL OR length(subject) <= 200);
-- Who gets the email: an address, or {field} of the record (say {email}).
ALTER TABLE automation_rule ADD COLUMN target text CHECK (target IS NULL OR length(target) <= 200);
ALTER TABLE automation_rule ADD COLUMN set_field text CHECK (set_field IS NULL OR set_field ~ '^[a-z][a-z0-9_]*$');
ALTER TABLE automation_rule ADD COLUMN set_value text CHECK (set_value IS NULL OR length(set_value) <= 300);

DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'automation_rule'::regclass AND contype = 'c'
       AND (pg_get_constraintdef(oid) LIKE '%action = ANY%' OR pg_get_constraintdef(oid) LIKE '%action%IN%' OR pg_get_constraintdef(oid) LIKE '%btrim(summary)%') LOOP
    EXECUTE format('ALTER TABLE automation_rule DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE automation_rule ADD CONSTRAINT automation_rule_action_check CHECK (action IN ('activity', 'note', 'set_field', 'email', 'webhook'));
ALTER TABLE automation_rule ADD CONSTRAINT automation_rule_summary_len CHECK (length(summary) <= 300);
ALTER TABLE automation_rule ADD CONSTRAINT automation_rule_summary_needed CHECK (action IN ('set_field') OR btrim(summary) <> '');
ALTER TABLE automation_rule ADD CONSTRAINT automation_rule_set_needed CHECK (action <> 'set_field' OR (set_field IS NOT NULL AND table_name IS NOT NULL));
ALTER TABLE automation_rule ADD CONSTRAINT automation_rule_email_needed CHECK (action <> 'email' OR btrim(COALESCE(target, '')) <> '');
