-- Whether goods that are out of stock can still be ordered (made to order, back-ordered). Off by default: such goods are shown as out of stock and cannot be bought.
ALTER TABLE shop_setting ADD COLUMN block_out_of_stock boolean NOT NULL DEFAULT false;
