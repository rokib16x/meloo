-- Foreign-key checks are not filtered by row-level security, so a plain FK lets one company point a row at
-- another company's row if it knows the id. Make every FK between tenant tables include tenant_id.
-- (Convention for new tables: reference (tenant_id, id), see CLAUDE.md. tests/schema.test.ts enforces it.)

ALTER TABLE app_user   ADD CONSTRAINT app_user_tenant_id_id_key   UNIQUE (tenant_id, id);
ALTER TABLE perm_group ADD CONSTRAINT perm_group_tenant_id_id_key UNIQUE (tenant_id, id);
ALTER TABLE role       ADD CONSTRAINT role_tenant_id_id_key       UNIQUE (tenant_id, id);
ALTER TABLE outlet     ADD CONSTRAINT outlet_tenant_id_id_key     UNIQUE (tenant_id, id);

ALTER TABLE perm_group_implies
  DROP CONSTRAINT perm_group_implies_group_id_fkey,
  DROP CONSTRAINT perm_group_implies_implied_group_id_fkey,
  ADD CONSTRAINT perm_group_implies_group_fk   FOREIGN KEY (tenant_id, group_id)         REFERENCES perm_group (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT perm_group_implies_implied_fk FOREIGN KEY (tenant_id, implied_group_id) REFERENCES perm_group (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE role_group
  DROP CONSTRAINT role_group_group_id_fkey,
  DROP CONSTRAINT role_group_role_id_fkey,
  ADD CONSTRAINT role_group_group_fk FOREIGN KEY (tenant_id, group_id) REFERENCES perm_group (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT role_group_role_fk  FOREIGN KEY (tenant_id, role_id)  REFERENCES role (tenant_id, id)       ON DELETE CASCADE;

ALTER TABLE user_role
  DROP CONSTRAINT user_role_role_id_fkey,
  DROP CONSTRAINT user_role_scope_fk,
  DROP CONSTRAINT user_role_user_id_fkey,
  ADD CONSTRAINT user_role_role_fk  FOREIGN KEY (tenant_id, role_id)  REFERENCES role (tenant_id, id)     ON DELETE CASCADE,
  ADD CONSTRAINT user_role_scope_fk FOREIGN KEY (tenant_id, scope_id) REFERENCES outlet (tenant_id, id)   ON DELETE CASCADE,
  ADD CONSTRAINT user_role_user_fk  FOREIGN KEY (tenant_id, user_id)  REFERENCES app_user (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE acl         DROP CONSTRAINT acl_group_id_fkey,         ADD CONSTRAINT acl_group_fk         FOREIGN KEY (tenant_id, group_id) REFERENCES perm_group (tenant_id, id) ON DELETE CASCADE;
ALTER TABLE record_rule DROP CONSTRAINT record_rule_group_id_fkey, ADD CONSTRAINT record_rule_group_fk FOREIGN KEY (tenant_id, group_id) REFERENCES perm_group (tenant_id, id) ON DELETE CASCADE;
ALTER TABLE session     DROP CONSTRAINT session_user_id_fkey,      ADD CONSTRAINT session_user_fk      FOREIGN KEY (tenant_id, user_id)  REFERENCES app_user (tenant_id, id)   ON DELETE CASCADE;
ALTER TABLE outlet      DROP CONSTRAINT outlet_parent_id_fkey,     ADD CONSTRAINT outlet_parent_fk     FOREIGN KEY (tenant_id, parent_id) REFERENCES outlet (tenant_id, id);
