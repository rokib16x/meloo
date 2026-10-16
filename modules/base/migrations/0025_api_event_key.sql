-- Every tenant table can be the target of a composite foreign key.
ALTER TABLE api_event ADD CONSTRAINT api_event_tenant_id_key UNIQUE (tenant_id, id);
