-- Coupon codes typed at the till are remembered on the sale, so uses can be counted.
ALTER TABLE pos_order ADD COLUMN coupons text[] NOT NULL DEFAULT '{}';
