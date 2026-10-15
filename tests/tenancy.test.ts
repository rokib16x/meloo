import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { appPool } from "../src/platform/db/pool";
import { installModules } from "../src/platform/modules/installer";
import { addNote, catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let a: string, b: string;

beforeAll(async () => {
  await freshDb();
  a = await newTenant("acme");
  b = await newTenant("beta");
  await installModules(a, catalogue, ["notes"]);
  await installModules(b, catalogue, ["notes"]);
  await addNote(await newUser(a, "ann"), "A's secret");
  await addNote(await newUser(b, "bob"), "B's secret");
});
afterAll(closePools);

describe("tenant isolation (row-level security)", () => {
  it("each tenant sees only its own rows", async () => {
    const titlesA = await withTenant(a, async (tx) => (await tx.query("SELECT title FROM note")).rows.map((r) => r.title));
    const titlesB = await withTenant(b, async (tx) => (await tx.query("SELECT title FROM note")).rows.map((r) => r.title));
    expect(titlesA).toEqual(["A's secret"]);
    expect(titlesB).toEqual(["B's secret"]);
  });

  it("sees nothing when no tenant is bound", async () => {
    const r = await appPool().query("SELECT count(*)::int AS n FROM note");
    expect(r.rows[0].n).toBe(0);
  });

  it("cannot write a row for another tenant", async () => {
    await expect(
      withTenant(a, (tx) => tx.query("INSERT INTO app_user (tenant_id, email, name) VALUES ($1, 'evil@example.test', 'evil')", [b])),
    ).rejects.toThrow(/row-level security/);
  });

  it("cannot read another tenant's module state or users even with a WHERE clause", async () => {
    const rows = await withTenant(a, async (tx) => (await tx.query("SELECT * FROM module_state WHERE tenant_id = $1", [b])).rows);
    expect(rows).toEqual([]);
  });

  it("the app role is neither superuser nor allowed to bypass RLS", async () => {
    const r = await appPool().query("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user");
    expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
  });

  it("the audit log is append-only for the app role", async () => {
    await expect(withTenant(a, (tx) => tx.query("DELETE FROM audit_log"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(a, (tx) => tx.query("UPDATE audit_log SET action = 'x'"))).rejects.toThrow(/permission denied/);
    const n = await withTenant(a, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM audit_log")).rows[0].n);
    expect(n).toBeGreaterThan(0);
  });
});
