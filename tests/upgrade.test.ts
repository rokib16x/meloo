import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCatalogue } from "../src/platform/modules/catalogue";
import { defineModule } from "../src/platform/modules/define";
import { installModules, pendingUpgrades, upgradeModules } from "../src/platform/modules/installer";
import { can, ForbiddenError, visibleMenus } from "../src/platform/security/authorize";
import base from "../modules/base/manifest";
import { closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

const entities = { "shop.item": { table: "note" } }; // table is irrelevant here; only permissions are exercised

const v1 = defineModule({
  name: "shop", version: "1.0.0", label: "Shop", category: "t", depends: ["base"], entities,
  groups: [
    { key: "shop.user", label: "Shop: User", implies: ["base.user"] },
    { key: "shop.manager", label: "Shop: Manager", implies: ["shop.user"] },
  ],
  acl: [
    { group: "shop.user", entity: "shop.item", read: true },
    { group: "shop.manager", entity: "shop.item", read: true, write: true },
  ],
  menus: [{ key: "shop.root", label: "Shop", route: "/shop", groups: ["shop.user"] }],
  roles: [{ name: "Shop Staff", groups: ["shop.user"] }],
});

const v2 = defineModule({
  name: "shop", version: "1.1.0", label: "Shop", category: "t", depends: ["base"], entities,
  groups: [
    { key: "shop.user", label: "Shop: Assistant", implies: ["base.user"] }, // label changed
    { key: "shop.auditor", label: "Shop: Auditor", implies: ["base.user"] }, // new; shop.manager removed
  ],
  acl: [
    { group: "shop.user", entity: "shop.item", read: true },
    { group: "shop.auditor", entity: "shop.item", read: true, actions: ["export"] },
  ],
  menus: [
    { key: "shop.root", label: "Shop", route: "/shop", groups: ["shop.user"] },
    { key: "shop.reports", label: "Shop reports", route: "/shop/reports", groups: ["shop.auditor"] },
  ],
  roles: [
    { name: "Shop Staff", groups: ["shop.user", "shop.auditor"] }, // gains a group
    { name: "Shop Lead", groups: ["shop.auditor"] }, // new
  ],
});

const cat1 = buildCatalogue([base, v1]);
const cat2 = buildCatalogue([base, v2]);

let t: string;
beforeAll(freshDb);
afterAll(closePools);

const groupKeys = (tid: string) => withTenant(tid, async (tx) => (await tx.query("SELECT key, label FROM perm_group WHERE module='shop' ORDER BY key")).rows);

describe("module upgrade", () => {
  it("reconciles permissions and menus with the new manifest, keeping people's roles", async () => {
    t = await newTenant("upg");
    await installModules(t, cat1, ["shop"]);
    const sam = await newUser(t, "sam", "Shop Staff");
    const roleBefore = await withTenant(t, async (tx) => (await tx.query("SELECT id FROM role WHERE name='Shop Staff'")).rows[0].id);
    expect(await withTenant(t, (tx) => can(tx, sam, cat1, "shop.item", "export"))).toBe(false);

    expect(await withTenant(t, (tx) => pendingUpgrades(tx, cat2))).toEqual([{ module: "shop", from: "1.0.0", to: "1.1.0" }]);
    expect(await upgradeModules(t, cat2)).toHaveLength(1);

    expect(await groupKeys(t)).toEqual([
      { key: "shop.auditor", label: "Shop: Auditor" },
      { key: "shop.user", label: "Shop: Assistant" },
    ]);
    const roleAfter = await withTenant(t, async (tx) => (await tx.query("SELECT id FROM role WHERE name='Shop Staff'")).rows[0].id);
    expect(roleAfter).toBe(roleBefore); // same role, so Sam keeps it
    expect(await withTenant(t, (tx) => can(tx, sam, cat2, "shop.item", "export"))).toBe(true); // gained via new group
    expect(await withTenant(t, (tx) => can(tx, sam, cat2, "shop.item", "write"))).toBe(false); // manager ACL is gone
    expect((await withTenant(t, (tx) => visibleMenus(tx, sam))).map((m) => m.key)).toEqual(["shop.root", "shop.reports"]);
    expect(await withTenant(t, async (tx) => (await tx.query("SELECT name FROM role WHERE module='shop' ORDER BY name")).rows.map((r) => r.name))).toEqual(["Shop Lead", "Shop Staff"]);
    expect(await withTenant(t, async (tx) => (await tx.query("SELECT version FROM module_state WHERE module='shop'")).rows[0].version)).toBe("1.1.0");
  });

  it("is a no-op when already current, and writes the audit trail", async () => {
    expect(await upgradeModules(t, cat2)).toEqual([]);
    const rows = await withTenant(t, async (tx) => (await tx.query("SELECT detail FROM audit_log WHERE action='module.upgrade'")).rows);
    expect(rows.map((r) => r.detail)).toEqual([{ from: "1.0.0", to: "1.1.0" }]);
  });

  it("only touches tenants that are behind", async () => {
    const other = await newTenant("upg2");
    await installModules(other, cat2, ["shop"]);
    expect(await upgradeModules(other, cat2)).toEqual([]);
  });

  it("needs base.apps_admin when a person triggers it", async () => {
    const tt = await newTenant("upg3");
    await installModules(tt, cat1, ["shop"]);
    const nobody = await newUser(tt, "nia");
    await expect(upgradeModules(tt, cat2, nobody.userId)).rejects.toBeInstanceOf(ForbiddenError);
    const owner = await newUser(tt, "olga", "Owner");
    expect(await upgradeModules(tt, cat2, owner.userId)).toHaveLength(1);
  });

  it("does not touch a custom role that already uses a module role's name", async () => {
    const tt = await newTenant("upg4");
    const owner = await newUser(tt, "ola", "Owner");
    await withTenant(tt, (tx) => tx.query("INSERT INTO role (tenant_id, module, name) VALUES ($1, NULL, 'Shop Staff')", [tt]));
    await expect(installModules(tt, cat1, ["shop"], owner.userId)).rejects.toThrow(/already exists/);
  });
});
