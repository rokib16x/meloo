-- A tip the customer adds at payment. It is paid with the bill, kept apart from sales and VAT, and owed on to the staff.
ALTER TABLE pos_order ADD COLUMN tip numeric(20, 2) NOT NULL DEFAULT 0 CHECK (tip >= 0);
