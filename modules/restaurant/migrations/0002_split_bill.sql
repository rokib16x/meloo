-- Splitting a bill by item: a tab can be paid in parts. A line records the sale it was paid on; the tab closes when every line that counts is paid.
ALTER TABLE rest_tab_line ADD COLUMN paid_order_id uuid;
ALTER TABLE rest_tab_line ADD CONSTRAINT rest_tab_line_paid_order_fk FOREIGN KEY (tenant_id, paid_order_id) REFERENCES pos_order (tenant_id, id);
ALTER TABLE rest_tab_line ADD CONSTRAINT rest_tab_line_paid_sent CHECK (paid_order_id IS NULL OR status = 'sent');
