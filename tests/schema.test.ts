import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { catalogue, closePools, freshDb, withAdmin } from "./helpers";

beforeAll(freshDb);
afterAll(closePools);

describe("schema rules every module must follow", () => {
  it("foreign keys between tenant tables include tenant_id (FK checks bypass row-level security)", async () => {
    const rows = await withAdmin(async (tx) =>
      (
        await tx.query(`
          SELECT c.conrelid::regclass::text AS tbl, c.conname
            FROM pg_constraint c
           WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
             AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.conrelid  AND a.attname = 'tenant_id')
             AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.confrelid AND a.attname = 'tenant_id')
             AND NOT EXISTS (
               SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attname = 'tenant_id' AND a.attnum = ANY (c.conkey))
           ORDER BY 1, 2`)
      ).rows,
    );
    expect(rows).toEqual([]);
  });

  it("every tenant table can be referenced safely: it has UNIQUE (tenant_id, id)", async () => {
    const rows = await withAdmin(async (tx) =>
      (
        await tx.query(`
          SELECT c.relname FROM pg_class c
           WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
             AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
             AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'id' AND NOT a.attisdropped)
             AND NOT EXISTS (
               SELECT 1 FROM pg_index i
                WHERE i.indrelid = c.oid AND i.indisunique AND i.indnatts = 2 AND i.indpred IS NULL
                  AND (SELECT array_agg(a.attname::text ORDER BY a.attname::text) FROM pg_attribute a
                        WHERE a.attrelid = c.oid AND a.attnum = ANY (i.indkey)) = ARRAY['id', 'tenant_id'])
             AND c.relname NOT IN ('audit_log', 'session', 'module_state', 'module_data', 'acl', 'record_rule', 'menu', 'perm_group_implies', 'role_group', 'user_role', 'platform_migration', 'test_sale')
           ORDER BY 1`)
      ).rows.map((r) => r.relname as string),
    );
    expect(rows).toEqual([]);
  });

  it("every tenant table has row-level security enabled and forced", async () => {
    const rows = await withAdmin(async (tx) =>
      (
        await tx.query(`
          SELECT c.relname FROM pg_class c
           WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
             AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
             AND NOT (c.relrowsecurity AND c.relforcerowsecurity)
           ORDER BY 1`)
      ).rows.map((r) => r.relname),
    );
    expect(rows).toEqual([]);
  });

  it("every table owned by a module's migrations is declared by that module, so uninstall can empty it", async () => {
    // Business tables (those with tenant_id) created by a module must be listed in ownedTables,
    // except platform tables from `base`.
    const declared = new Set([...catalogue.modules.values()].flatMap((m) => [...(m.ownedTables ?? []), ...(m.appendOnlyTables ?? [])]));
    const platform = new Set(["tenant", "app_user", "perm_group", "perm_group_implies", "role", "role_group", "user_role", "acl", "record_rule", "menu", "module_state", "module_data", "audit_log", "session", "outlet", "doc_sequence", "applied_bundle", "password_reset", "outbox", "user_totp", "user_recovery_code", "job", "job_schedule", "file", "api_idempotency", "record_note", "record_activity", "custom_field", "custom_value", "field_rule", "automation_rule", "saved_search", "api_event", "webhook", "api_token", "mail_template", "report_subscription", "auth_policy", "api_client"]);
    const rows = await withAdmin(async (tx) =>
      (
        await tx.query(`
          SELECT c.relname FROM pg_class c
           WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
             AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
           ORDER BY 1`)
      ).rows.map((r) => r.relname as string),
    );
    const undeclared = rows.filter((t) => !platform.has(t) && !declared.has(t) && t !== "test_sale");
    expect(undeclared).toEqual([]);
  });
});
