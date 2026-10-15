-- Lets other modules reference contacts with a tenant-safe composite foreign key.
ALTER TABLE party ADD CONSTRAINT party_tenant_id_id_key UNIQUE (tenant_id, id);
