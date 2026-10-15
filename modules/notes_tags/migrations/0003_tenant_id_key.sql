ALTER TABLE note_tag ADD CONSTRAINT note_tag_tenant_id_id_key UNIQUE (tenant_id, id);
