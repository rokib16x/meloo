-- A refund of part of a line must be worked out from what the sale actually charged, not from the unit price again,
-- or refunding a sale piece by piece drifts a cent or two from what was taken. So the line amounts become ordinary
-- columns that the service fills in (sales use the same formula as before; refunds take a pro-rata share).
ALTER TABLE pos_line ALTER COLUMN line_subtotal DROP EXPRESSION;
ALTER TABLE pos_line ALTER COLUMN tax_amount DROP EXPRESSION;
ALTER TABLE pos_line ALTER COLUMN line_subtotal SET NOT NULL;
ALTER TABLE pos_line ALTER COLUMN tax_amount SET NOT NULL;
