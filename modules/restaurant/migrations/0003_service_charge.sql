-- Service charge: a share of the bill added as its own line when a tab is paid, booked to a service product the company chooses.
CREATE TABLE rest_setting (
  tenant_id uuid PRIMARY KEY REFERENCES tenant(id) ON DELETE CASCADE,
  service_charge_pct numeric(5, 2) NOT NULL DEFAULT 0 CHECK (service_charge_pct >= 0 AND service_charge_pct <= 100),
  service_product_id uuid,
  FOREIGN KEY (tenant_id, service_product_id) REFERENCES product (tenant_id, id)
);
ALTER TABLE rest_setting ENABLE ROW LEVEL SECURITY;
ALTER TABLE rest_setting FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON rest_setting USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());
