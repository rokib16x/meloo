-- "Baking" and "baking" are the same skill.
ALTER TABLE hr_skill DROP CONSTRAINT hr_skill_tenant_id_name_key;
CREATE UNIQUE INDEX hr_skill_name_ci ON hr_skill (tenant_id, lower(name));
