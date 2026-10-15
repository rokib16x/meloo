-- Currencies and exchange rates. The company keeps its books in one base currency; a rate says how much base currency one unit of a foreign currency is worth on a day.
CREATE TABLE company_currency (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  base_code text NOT NULL CHECK (base_code ~ '^[A-Z]{3}$')
);
CREATE TABLE currency (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[A-Z]{3}$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  symbol text,
  is_active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);
CREATE TABLE currency_rate (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL,
  rate_date date NOT NULL,
  -- Base currency per one unit of this currency.
  rate numeric(20, 8) NOT NULL CHECK (rate > 0),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code, rate_date),
  FOREIGN KEY (tenant_id, code) REFERENCES currency (tenant_id, code)
);
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['company_currency', 'currency', 'currency_rate'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
