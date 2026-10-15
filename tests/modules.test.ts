import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCatalogue } from "../src/platform/modules/catalogue";
import { defineModule } from "../src/platform/modules/define";
import { disableModule, getStates, installModules, ModuleError, planUninstall, uninstallModule } from "../src/platform/modules/installer";
import { addNote, catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";
import base from "../modules/base/manifest";
import notes from "../modules/notes/manifest";

const BASE_GROUPS = base.groups!.length; // groups Meloo itself registers

beforeAll(freshDb);
afterAll(closePools);

const states = (t: string) => withTenant(t, getStates);
const count = (t: string, table: string) => withTenant(t, async (tx) => (await tx.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n as number);

describe("provisioning", () => {
  it("a new tenant has only the protected core installed, with its groups, menus and Owner role", async () => {
    const t = await newTenant("prov");
    expect([...(await states(t))]).toEqual([["base", "installed"]]);
    expect(await count(t, "perm_group")).toBe(BASE_GROUPS);
    expect(await count(t, "role")).toBe(1);
    expect(await count(t, "menu")).toBe(2);
  });
});

describe("install", () => {
  it("installs dependencies and glue modules and registers their permissions", async () => {
    const t = await newTenant("inst");
    const plan = await installModules(t, catalogue, ["notes_tags"]);
    expect(plan.steps.map((s) => s.name)).toEqual(["notes", "notes_tags", "notes_digest"]);
    expect(Object.fromEntries(await states(t))).toMatchObject({ notes: "installed", notes_tags: "installed", notes_digest: "installed" });
    expect(await count(t, "role")).toBe(4); // Owner + three Notes roles
    expect(await count(t, "record_rule")).toBe(5);
  });

  it("is idempotent", async () => {
    const t = await newTenant("idem");
    await installModules(t, catalogue, ["notes"]);
    expect((await installModules(t, catalogue, ["notes"])).steps).toEqual([]);
    expect(await count(t, "perm_group")).toBe(BASE_GROUPS + 3);
  });

  it("installing for one tenant does not touch another", async () => {
    const a = await newTenant("one");
    const b = await newTenant("two");
    await installModules(a, catalogue, ["notes"]);
    expect([...(await states(b)).keys()]).toEqual(["base"]);
  });

  it("is all-or-nothing when a module fails", async () => {
    const boom = defineModule({ name: "boom", version: "1.0.0", label: "Boom", category: "t", depends: ["notes"], install: async () => { throw new Error("seed failed"); } });
    const cat = buildCatalogue([base, notes, boom]);
    const t = await newTenant("boom");
    await expect(installModules(t, cat, ["boom"])).rejects.toThrow("seed failed");
    expect([...(await states(t)).keys()]).toEqual(["base"]); // notes was rolled back too
    expect(await count(t, "perm_group")).toBe(BASE_GROUPS);
  });

  it("records seed rows so uninstall can remove them", async () => {
    const seeded = defineModule({
      name: "seeded", version: "1.0.0", label: "Seeded", category: "t", depends: ["notes"],
      install: async ({ tx, tenantId, record }) => {
        const u = await tx.query("INSERT INTO app_user (tenant_id, email, name) VALUES ($1,'seed@example.test','Seed') RETURNING id", [tenantId]);
        await record("app_user", u.rows[0].id);
      },
    });
    const cat = buildCatalogue([base, notes, seeded]);
    const t = await newTenant("seed");
    await installModules(t, cat, ["seeded"]);
    expect(await count(t, "app_user")).toBe(1);
    await uninstallModule(t, cat, "seeded");
    expect(await count(t, "app_user")).toBe(0);
  });
});

describe("disable (default, reversible)", () => {
  it("disables dependents too and keeps all data", async () => {
    const t = await newTenant("dis");
    await installModules(t, catalogue, ["notes_tags"]);
    const u = await newUser(t, "uma", "Notes Member");
    await addNote(u, "keep me");
    expect(await disableModule(t, catalogue, "notes")).toEqual(["notes_digest", "notes_tags", "notes"]);
    expect(await count(t, "note")).toBe(1);
    expect(await count(t, "perm_group")).toBe(BASE_GROUPS + 3);
  });

  it("refuses to disable the core", async () => {
    const t = await newTenant("core");
    await expect(disableModule(t, catalogue, "base")).rejects.toBeInstanceOf(ModuleError);
  });
});

describe("uninstall (deletes this tenant's data)", () => {
  it("previews the impact, then removes data, permissions and menus but leaves the shared tables", async () => {
    const t = await newTenant("rm");
    await installModules(t, catalogue, ["notes_tags"]);
    const u = await newUser(t, "ulf", "Notes Member");
    await addNote(u, "one");
    await addNote(u, "two");

    const preview = await withTenant(t, (tx) => planUninstall(tx, catalogue, "notes"));
    expect(preview.remove).toEqual(["notes_digest", "notes_tags", "notes"]);
    expect(preview.dataImpact).toContainEqual({ module: "notes", table: "note", rows: 2 });

    await uninstallModule(t, catalogue, "notes");
    expect([...(await states(t)).keys()]).toEqual(["base"]);
    expect(await count(t, "note")).toBe(0);
    expect(await count(t, "perm_group")).toBe(BASE_GROUPS);
    expect(await count(t, "acl")).toBe(0);
    expect(await count(t, "record_rule")).toBe(0);
    expect(await count(t, "menu")).toBe(2);
    expect(await count(t, "role")).toBe(1);
    expect(await count(t, "user_role")).toBe(0); // the member's role link went with the role

    const tables = await withAdmin(async (tx) => (await tx.query("SELECT to_regclass('note') AS n")).rows[0].n);
    expect(tables).toBe("note"); // table still exists for other tenants
  });

  it("only removes the requested tenant's data", async () => {
    const a = await newTenant("keep");
    const b = await newTenant("drop");
    await installModules(a, catalogue, ["notes"]);
    await installModules(b, catalogue, ["notes"]);
    await addNote(await newUser(a, "kim"), "stay");
    await addNote(await newUser(b, "lee"), "go");
    await uninstallModule(b, catalogue, "notes");
    expect(await count(a, "note")).toBe(1);
  });

  it("a data guard can refuse deletion; nothing changes, and disabling is still possible", async () => {
    const guarded = defineModule({
      name: "guarded", version: "1.0.0", label: "Guarded", category: "t", depends: ["notes"],
      dataGuard: async ({ tx }) => {
        const r = await tx.query("SELECT count(*)::int AS n FROM note");
        return r.rows[0].n ? "posted records reference this module" : null;
      },
    });
    const cat = buildCatalogue([base, notes, guarded]);
    const t = await newTenant("guard");
    await installModules(t, cat, ["guarded"]);
    await addNote(await newUser(t, "gus"), "posted");
    await expect(uninstallModule(t, cat, "notes")).rejects.toThrow(/posted records/);
    expect(Object.fromEntries(await states(t))).toMatchObject({ notes: "installed", guarded: "installed" });
    expect(await disableModule(t, cat, "notes")).toContain("guarded");
  });

  it("refuses to remove the core", async () => {
    const t = await newTenant("nocore");
    await expect(uninstallModule(t, catalogue, "base")).rejects.toThrow(/core module/);
  });
});

describe("audit", () => {
  it("records installs, disables and uninstalls", async () => {
    const t = await newTenant("aud");
    await installModules(t, catalogue, ["notes"]);
    await disableModule(t, catalogue, "notes");
    await uninstallModule(t, catalogue, "notes");
    const actions = await withTenant(t, async (tx) => (await tx.query("SELECT action FROM audit_log ORDER BY id")).rows.map((r) => r.action));
    expect(actions).toEqual(["module.install", "module.install", "module.disable", "module.uninstall"]);
  });
});
