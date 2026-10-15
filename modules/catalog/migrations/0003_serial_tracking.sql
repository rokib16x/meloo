-- A third kind of tracking: every unit has its own serial number.
ALTER TABLE product DROP CONSTRAINT product_tracking_check;
ALTER TABLE product ADD CONSTRAINT product_tracking_check CHECK (tracking IN ('none', 'lot', 'lot_expiry', 'serial'));
ALTER TABLE product_template DROP CONSTRAINT product_template_tracking_check;
ALTER TABLE product_template ADD CONSTRAINT product_template_tracking_check CHECK (tracking IN ('none', 'lot', 'lot_expiry', 'serial'));
