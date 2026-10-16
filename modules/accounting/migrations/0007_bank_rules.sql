-- Bank rules: when a statement line looks like this, book it to this account (bank charges, interest, salaries paid, and so on).
CREATE TABLE bank_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (btrim(name) <> ''),
  seq int NOT NULL DEFAULT 10,
  direction text NOT NULL DEFAULT 'any' CHECK (direction IN ('in', 'out', 'any')),
  -- Matches when the line's description or reference contains this text, ignoring capitals.
  contains text,
  -- Limits on the size of the line, ignoring whether money came in or went out.
  amount_min numeric(20, 2) CHECK (amount_min >= 0),
  amount_max numeric(20, 2) CHECK (amount_max >= 0),
  account_id uuid NOT NULL,
  label text,
  -- Automatic rules are applied by "Apply the rules"; the others are only offered as a suggestion on the line.
  is_auto boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  CHECK (contains IS NOT NULL OR amount_min IS NOT NULL OR amount_max IS NOT NULL),
  CHECK (amount_min IS NULL OR amount_max IS NULL OR amount_min <= amount_max),
  FOREIGN KEY (tenant_id, account_id) REFERENCES account (tenant_id, id)
);
ALTER TABLE bank_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE bank_rule FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON bank_rule USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
