-- Unbuild: a made order can be taken apart again. The movements it made are reversed together; the order stays "done" and records when it was unbuilt.
ALTER TABLE mrp_order ADD COLUMN unbuilt_at timestamptz;
ALTER TABLE mrp_order ADD COLUMN unbuilt_by uuid;
ALTER TABLE mrp_order ADD CONSTRAINT mrp_order_unbuilt_done CHECK (unbuilt_at IS NULL OR state = 'done');
