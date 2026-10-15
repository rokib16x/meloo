-- Two more ways to pay: a gift card (its code goes in the reference) and loyalty points. Packs check and spend them.
ALTER TABLE pos_payment DROP CONSTRAINT IF EXISTS pos_payment_method_check;
ALTER TABLE pos_payment ADD CONSTRAINT pos_payment_method_check CHECK (method IN ('cash', 'card', 'mobile', 'other', 'gift_card', 'loyalty'));
