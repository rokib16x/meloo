ALTER TABLE mm_delivery ADD CONSTRAINT mm_delivery_tenant_id_key UNIQUE (tenant_id, id);
