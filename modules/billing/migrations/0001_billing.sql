-- Customer invoices, supplier bills, credit/debit notes, payments and their allocations.
-- Posting an invoice or payment books it to the ledger in the same transaction.

CREATE FUNCTION posted_doc_update_guard() RETURNS trigger LANGUAGE plpgsql AS
$$
BEGIN
  IF OLD.status = 'draft' THEN RETURN NEW; END IF;
  IF OLD.status = 'posted' AND NEW.status = 'cancelled'
     AND (to_jsonb(NEW) - ARRAY['status', 'updated_at']) IS NOT DISTINCT FROM (to_jsonb(OLD) - ARRAY['status', 'updated_at']) THEN
    RETURN NEW;                                   -- the only allowed change: cancelling (which reverses the ledger entry)
  END IF;
  RAISE EXCEPTION 'a posted document cannot be changed' USING ERRCODE = '23514';
END
$$;

CREATE TABLE invoice (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  -- out_invoice: we bill a customer. in_bill: a supplier bills us. out_refund / in_refund: credit / debit notes.
  kind text NOT NULL CHECK (kind IN ('out_invoice', 'in_bill', 'out_refund', 'in_refund')),
  number text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'posted', 'cancelled')),
  party_id uuid NOT NULL,
  invoice_date date NOT NULL,
  due_date date NOT NULL,
  ref text,                                       -- the supplier's own invoice number for bills
  note text,
  source_type text,
  source_id uuid,
  original_invoice_id uuid,                       -- for refunds: the invoice being credited
  tags jsonb NOT NULL DEFAULT '{}',               -- analytic tags applied to every ledger line: {dimension id: value id}
  subtotal numeric(20, 2) NOT NULL DEFAULT 0,
  tax_total numeric(20, 2) NOT NULL DEFAULT 0,
  total numeric(20, 2) NOT NULL DEFAULT 0,
  move_id uuid,
  created_by uuid NOT NULL,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (status = 'draft' OR (number IS NOT NULL AND move_id IS NOT NULL)),
  CHECK (due_date >= invoice_date),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, original_invoice_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX invoice_party_idx ON invoice (tenant_id, party_id, status);
CREATE INDEX invoice_source_idx ON invoice (tenant_id, source_type, source_id);

CREATE TABLE invoice_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL,
  seq int NOT NULL,
  product_id uuid,
  description text NOT NULL CHECK (btrim(description) <> ''),
  account_id uuid NOT NULL,                       -- income account for sales, expense/stock account for bills
  qty numeric(24, 6) NOT NULL CHECK (qty > 0),
  unit_price numeric(20, 4) NOT NULL CHECK (unit_price >= 0),
  discount_pct numeric(7, 4) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  tax_rate numeric(7, 4) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  line_subtotal numeric(20, 2) GENERATED ALWAYS AS (round(qty * unit_price * (1 - discount_pct / 100), 2)) STORED,
  tax_amount numeric(20, 2) GENERATED ALWAYS AS (round(round(qty * unit_price * (1 - discount_pct / 100), 2) * tax_rate / 100, 2)) STORED,
  tags jsonb NOT NULL DEFAULT '{}',
  source_line_id uuid,                            -- the order line this bills (sales_line / purchase_line)
  UNIQUE (tenant_id, id),
  UNIQUE (invoice_id, seq),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id),
  FOREIGN KEY (tenant_id, account_id) REFERENCES account (tenant_id, id)
);

CREATE TABLE payment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('in', 'out')),   -- in: a customer pays us. out: we pay a supplier.
  number text NOT NULL,
  status text NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'cancelled')),
  party_id uuid NOT NULL,
  journal_id uuid NOT NULL,
  payment_date date NOT NULL,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  ref text,
  memo text,
  move_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, party_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, journal_id) REFERENCES journal (tenant_id, id),
  FOREIGN KEY (tenant_id, move_id) REFERENCES move (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);

-- Which payment (or credit note) settles how much of which invoice.
CREATE TABLE invoice_allocation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL,
  payment_id uuid,
  refund_id uuid,
  amount numeric(20, 2) NOT NULL CHECK (amount > 0),
  allocated_on date NOT NULL DEFAULT current_date,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK ((payment_id IS NOT NULL)::int + (refund_id IS NOT NULL)::int = 1),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, payment_id) REFERENCES payment (tenant_id, id),
  FOREIGN KEY (tenant_id, refund_id) REFERENCES invoice (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX invoice_allocation_invoice_idx ON invoice_allocation (tenant_id, invoice_id);

-- Allocations can never exceed what the invoice is worth or what the payment/credit note carries.
-- The documents are locked first so two people allocating at once cannot both pass the check.
CREATE FUNCTION invoice_allocation_check() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE inv_total numeric; inv_status text; src numeric; used_inv numeric; used_src numeric;
BEGIN
  SELECT total, status INTO inv_total, inv_status FROM invoice WHERE id = NEW.invoice_id FOR UPDATE;
  IF inv_status <> 'posted' THEN RAISE EXCEPTION 'only posted invoices can be settled' USING ERRCODE = '23514'; END IF;
  SELECT COALESCE(sum(amount), 0) INTO used_inv FROM invoice_allocation WHERE invoice_id = NEW.invoice_id;
  IF used_inv + NEW.amount > inv_total THEN RAISE EXCEPTION 'allocation exceeds what is still owed on the invoice' USING ERRCODE = '23514'; END IF;

  IF NEW.payment_id IS NOT NULL THEN
    SELECT amount INTO src FROM payment WHERE id = NEW.payment_id AND status = 'posted' FOR UPDATE;
    IF src IS NULL THEN RAISE EXCEPTION 'the payment is not available' USING ERRCODE = '23514'; END IF;
    SELECT COALESCE(sum(amount), 0) INTO used_src FROM invoice_allocation WHERE payment_id = NEW.payment_id;
  ELSE
    SELECT total INTO src FROM invoice WHERE id = NEW.refund_id AND status = 'posted' FOR UPDATE;
    IF src IS NULL THEN RAISE EXCEPTION 'the credit note is not available' USING ERRCODE = '23514'; END IF;
    SELECT COALESCE(sum(amount), 0) INTO used_src FROM invoice_allocation WHERE refund_id = NEW.refund_id;
  END IF;
  IF used_src + NEW.amount > src THEN RAISE EXCEPTION 'allocation exceeds the amount available on the payment or credit note' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER invoice_allocation_check BEFORE INSERT ON invoice_allocation FOR EACH ROW EXECUTE FUNCTION invoice_allocation_check();

CREATE TRIGGER invoice_update_guard BEFORE UPDATE ON invoice FOR EACH ROW EXECUTE FUNCTION posted_doc_update_guard();
CREATE TRIGGER invoice_delete_guard BEFORE DELETE ON invoice FOR EACH ROW EXECUTE FUNCTION doc_delete_guard();
CREATE TRIGGER invoice_line_guard BEFORE INSERT OR UPDATE OR DELETE ON invoice_line
  FOR EACH ROW EXECUTE FUNCTION doc_lines_guard('invoice', 'invoice_id', 'line_subtotal', 'tax_amount');
CREATE TRIGGER payment_update_guard BEFORE UPDATE ON payment FOR EACH ROW EXECUTE FUNCTION posted_doc_update_guard();
CREATE FUNCTION payment_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'payments cannot be deleted; cancel them' USING ERRCODE = '23514'; END $$;
CREATE TRIGGER payment_no_delete BEFORE DELETE ON payment FOR EACH ROW EXECUTE FUNCTION payment_no_delete();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoice', 'invoice_line', 'payment', 'invoice_allocation'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;
