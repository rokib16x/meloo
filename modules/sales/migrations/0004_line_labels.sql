-- Section headings and notes between the lines of a quote ("Hardware", "Delivery is by sea freight").
-- They are not products and carry no money; `before` is how many product lines come before them.
CREATE TABLE sales_line_label (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  order_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('section', 'note')),
  text text NOT NULL CHECK (btrim(text) <> '' AND length(text) <= 500),
  before int NOT NULL CHECK (before >= 0),
  seq int NOT NULL,
  UNIQUE (tenant_id, id),
  UNIQUE (order_id, seq),
  FOREIGN KEY (tenant_id, order_id) REFERENCES sales_order (tenant_id, id) ON DELETE CASCADE
);
ALTER TABLE sales_line_label ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_line_label FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON sales_line_label USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
