-- Paying less than is owed and marking the invoice fully paid: the gap is written off to an account of the person's choosing.
-- The write-off is a settlement of its own (neither a payment nor a credit note), with the ledger entry that books it.
ALTER TABLE invoice_allocation ADD COLUMN writeoff_move_id uuid;
ALTER TABLE invoice_allocation ADD COLUMN writeoff_label text;
ALTER TABLE invoice_allocation ADD FOREIGN KEY (tenant_id, writeoff_move_id) REFERENCES move (tenant_id, id);
ALTER TABLE invoice_allocation DROP CONSTRAINT invoice_allocation_check;
ALTER TABLE invoice_allocation ADD CONSTRAINT invoice_allocation_source_check
  CHECK ((payment_id IS NOT NULL)::int + (refund_id IS NOT NULL)::int + (writeoff_move_id IS NOT NULL)::int = 1);

CREATE OR REPLACE FUNCTION invoice_allocation_check() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE inv_total numeric; inv_status text; src numeric; used_inv numeric; used_src numeric;
BEGIN
  SELECT total, status INTO inv_total, inv_status FROM invoice WHERE id = NEW.invoice_id FOR UPDATE;
  IF inv_status <> 'posted' THEN RAISE EXCEPTION 'only posted invoices can be settled' USING ERRCODE = '23514'; END IF;
  SELECT COALESCE(sum(amount), 0) INTO used_inv FROM invoice_allocation WHERE invoice_id = NEW.invoice_id OR refund_id = NEW.invoice_id;
  IF used_inv + NEW.amount > inv_total THEN RAISE EXCEPTION 'allocation exceeds what is still owed on the invoice' USING ERRCODE = '23514'; END IF;

  IF NEW.payment_id IS NOT NULL THEN
    SELECT amount INTO src FROM payment WHERE id = NEW.payment_id AND status = 'posted' FOR UPDATE;
    IF src IS NULL THEN RAISE EXCEPTION 'the payment is not available' USING ERRCODE = '23514'; END IF;
    SELECT COALESCE(sum(amount), 0) INTO used_src FROM invoice_allocation WHERE payment_id = NEW.payment_id;
  ELSIF NEW.refund_id IS NOT NULL THEN
    SELECT total INTO src FROM invoice WHERE id = NEW.refund_id AND status = 'posted' FOR UPDATE;
    IF src IS NULL THEN RAISE EXCEPTION 'the credit note is not available' USING ERRCODE = '23514'; END IF;
    SELECT COALESCE(sum(amount), 0) INTO used_src FROM invoice_allocation WHERE refund_id = NEW.refund_id OR invoice_id = NEW.refund_id;
  ELSE
    -- A write-off carries exactly what it settles.
    RETURN NEW;
  END IF;
  IF used_src + NEW.amount > src THEN RAISE EXCEPTION 'allocation exceeds the amount available on the payment or credit note' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END
$$;
