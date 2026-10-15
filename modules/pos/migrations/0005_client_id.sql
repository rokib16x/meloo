-- A till can send the same sale twice (a lost reply, or a sale made offline and sent later): the id the till made for it says it is the same sale.
ALTER TABLE pos_order ADD COLUMN client_id uuid;
CREATE UNIQUE INDEX pos_order_client_id ON pos_order (tenant_id, client_id) WHERE client_id IS NOT NULL;
