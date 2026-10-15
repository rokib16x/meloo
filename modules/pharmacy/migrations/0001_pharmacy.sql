-- Pharmacy: medicine schedules, prescriptions and a dispensing log.
CREATE TABLE pharmacy_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id uuid NOT NULL,
  -- otc: anyone may sell. rx: needs a prescription and a pharmacist. controlled: also sold only to the patient named on it.
  schedule text NOT NULL DEFAULT 'otc' CHECK (schedule IN ('otc', 'rx', 'controlled')),
  generic_name text,
  strength text,
  form text,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, product_id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

CREATE TABLE pharmacy_prescription (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  number text NOT NULL,
  patient_id uuid NOT NULL,
  prescriber_name text NOT NULL CHECK (btrim(prescriber_name) <> ''),
  prescriber_reg text,
  issued_on date NOT NULL,
  valid_until date NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'void')),
  note text,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, number),
  CHECK (valid_until >= issued_on),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id) REFERENCES party (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app_user (tenant_id, id)
);
CREATE INDEX pharmacy_rx_patient_idx ON pharmacy_prescription (tenant_id, patient_id, status);

CREATE TABLE pharmacy_rx_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  rx_id uuid NOT NULL,
  seq int NOT NULL,
  product_id uuid NOT NULL,
  qty_prescribed numeric(24, 6) NOT NULL CHECK (qty_prescribed > 0),
  qty_dispensed numeric(24, 6) NOT NULL DEFAULT 0 CHECK (qty_dispensed >= 0 AND qty_dispensed <= qty_prescribed),
  directions text,
  UNIQUE (tenant_id, id),
  UNIQUE (rx_id, seq),
  FOREIGN KEY (tenant_id, rx_id) REFERENCES pharmacy_prescription (tenant_id, id),
  FOREIGN KEY (tenant_id, product_id) REFERENCES product (tenant_id, id)
);

-- Every handover of medicine against a prescription. A refund adds a negative row; nothing is edited.
CREATE TABLE pharmacy_dispense (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  outlet_id uuid NOT NULL,
  rx_line_id uuid NOT NULL,
  pos_line_id uuid NOT NULL,
  qty numeric(24, 6) NOT NULL CHECK (qty <> 0),
  dispensed_by uuid NOT NULL,
  dispensed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
  FOREIGN KEY (tenant_id, rx_line_id) REFERENCES pharmacy_rx_line (tenant_id, id),
  FOREIGN KEY (tenant_id, pos_line_id) REFERENCES pos_line (tenant_id, id),
  FOREIGN KEY (tenant_id, dispensed_by) REFERENCES app_user (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pharmacy_item', 'pharmacy_prescription', 'pharmacy_rx_line', 'pharmacy_dispense'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'meloo_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON pharmacy_dispense FROM meloo_app;
    REVOKE DELETE, TRUNCATE ON pharmacy_prescription, pharmacy_rx_line FROM meloo_app;
  END IF;
END $$;
