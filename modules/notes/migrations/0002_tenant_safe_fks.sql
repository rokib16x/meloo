ALTER TABLE note ADD CONSTRAINT note_tenant_id_id_key UNIQUE (tenant_id, id);
ALTER TABLE note DROP CONSTRAINT note_owner_id_fkey,
  ADD CONSTRAINT note_owner_fk FOREIGN KEY (tenant_id, owner_id) REFERENCES app_user (tenant_id, id);
