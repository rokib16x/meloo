-- Credit notes can be larger than what is still owed: the rest is credit for the customer (or from the supplier),
-- used on other invoices (allocation with refund_id = the credit note) or paid back (a payment allocated to the credit note,
-- invoice_id = the credit note). Both uses count against what the credit note carries, so the check adds them together.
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
  ELSE
    SELECT total INTO src FROM invoice WHERE id = NEW.refund_id AND status = 'posted' FOR UPDATE;
    IF src IS NULL THEN RAISE EXCEPTION 'the credit note is not available' USING ERRCODE = '23514'; END IF;
    SELECT COALESCE(sum(amount), 0) INTO used_src FROM invoice_allocation WHERE refund_id = NEW.refund_id OR invoice_id = NEW.refund_id;
  END IF;
  IF used_src + NEW.amount > src THEN RAISE EXCEPTION 'allocation exceeds the amount available on the payment or credit note' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END
$$;

-- Which side a payment is on. Money out to a customer is a refund of their credit; money in from a supplier is theirs.
-- Empty on older payments, which follow their direction (in = customer, out = supplier).
ALTER TABLE payment ADD COLUMN partner_type text CHECK (partner_type IN ('customer', 'supplier'));
