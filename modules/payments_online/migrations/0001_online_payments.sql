-- Online payments: which payment services a company has switched on, a pay link per invoice, and every attempt a customer makes to pay.
CREATE TABLE pay_provider (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  enabled boolean NOT NULL DEFAULT false,
  mode text NOT NULL DEFAULT 'test' CHECK (mode IN ('test', 'live')),
  -- Keys and secrets, as one encrypted JSON object (see src/platform/auth/secrets.ts). Never shown again after saving.
  config_enc text NOT NULL,
  -- Where the money lands, and who the payment is booked as. The person must still be allowed to register payments.
  journal_id uuid NOT NULL,
  outlet_id uuid NOT NULL,
  configured_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code),
  FOREIGN KEY (tenant_id, journal_id) REFERENCES journal (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, configured_by) REFERENCES app_user (tenant_id, id)
);

-- One link per invoice. Only a hash of the secret part is kept, so a new link replaces the old one.
CREATE TABLE pay_link (
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, invoice_id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

CREATE TABLE pay_transaction (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  provider_id uuid NOT NULL,
  invoice_id uuid NOT NULL,
  party_id uuid NOT NULL,
  amount numeric(18, 2) NOT NULL CHECK (amount > 0),
  currency text,
  -- What we send to the provider and get back in its callback: unique, hard to guess, never reused.
  reference text NOT NULL,
  state text NOT NULL DEFAULT 'pending' -- paid: the service took the money but booking it failed (a person retries); done: booked against the invoice.
  CHECK (state IN ('pending', 'paid', 'done', 'failed', 'cancelled')),
  provider_ref text,
  payment_id uuid,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (tenant_id, id),
  UNIQUE (reference),
  FOREIGN KEY (tenant_id, provider_id) REFERENCES pay_provider (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, payment_id) REFERENCES payment (tenant_id, id)
);
CREATE INDEX pay_transaction_invoice_idx ON pay_transaction (tenant_id, invoice_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pay_provider', 'pay_link', 'pay_transaction'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
