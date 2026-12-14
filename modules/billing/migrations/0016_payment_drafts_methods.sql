-- Payments prepared ahead and posted later (a batch of cheques to sign, receipts typed by a clerk and checked by a manager).
-- A draft is only the request: no number, no ledger entry. Posting it records an ordinary payment, which then gets its
-- number, so a draft that is thrown away leaves no gap.
CREATE TABLE payment_draft (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('in', 'out')),
  party_id uuid NOT NULL,
  journal_id uuid NOT NULL,
  payment_date date NOT NULL,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  currency text,
  ref text,
  method text,
  cheque_number text,
  -- What the person asked for, as the payment form sends it (applied to oldest invoices, or to named invoices, withholding...).
  input jsonb NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted')),
  payment_id uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, journal_id) REFERENCES journal (tenant_id, id),
  FOREIGN KEY (tenant_id, payment_id) REFERENCES payment (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id),
  CHECK ((status = 'posted') = (payment_id IS NOT NULL))
);
CREATE INDEX payment_draft_open ON payment_draft (tenant_id, kind) WHERE status = 'draft';

-- How the money moves, and the cheque's number when it is a cheque. Set when the payment is recorded.
ALTER TABLE payment ADD COLUMN method text CHECK (method IN ('transfer', 'cheque', 'cash', 'card', 'online'));
ALTER TABLE payment ADD COLUMN cheque_number text;
ALTER TABLE payment_draft ADD CHECK (method IN ('transfer', 'cheque', 'cash', 'card', 'online'));

-- "Sent": the cheque was handed over or the transfer instruction went to the bank. Kept apart from the payment, which is
-- frozen once posted; taking the mark off removes the row.
CREATE TABLE payment_send (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL,
  sent_on date NOT NULL,
  sent_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, payment_id),
  FOREIGN KEY (tenant_id, payment_id) REFERENCES payment (tenant_id, id),
  FOREIGN KEY (tenant_id, sent_by) REFERENCES app_user (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['payment_draft', 'payment_send'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
