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
    const declared = new Set([...catalogue.modules.values()].flatMap((m) => m.ownedTables ?? []));
    const platform = new Set(["tenant", "app_user", "perm_group", "perm_group_implies", "role", "role_group", "user_role", "acl", "record_rule", "menu", "module_state", "module_data", "audit_log", "session", "outlet"]);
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
