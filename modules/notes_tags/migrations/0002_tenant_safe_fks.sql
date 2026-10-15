ALTER TABLE note_tag
  DROP CONSTRAINT note_tag_note_id_fkey,
  DROP CONSTRAINT note_tag_owner_id_fkey,
  ADD CONSTRAINT note_tag_note_fk  FOREIGN KEY (tenant_id, note_id)  REFERENCES note (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT note_tag_owner_fk FOREIGN KEY (tenant_id, owner_id) REFERENCES app_user (tenant_id, id);
