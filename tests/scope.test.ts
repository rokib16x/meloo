import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildCatalogue } from "../src/platform/modules/catalogue";
import { defineModule } from "../src/platform/modules/define";
import { installModules } from "../src/platform/modules/installer";
import { createOutlet, listOutlets, OrgError, rootOutletId, updateOutlet } from "../src/platform/org/outlets";
import { listRoles, listUsers, setUserRoles } from "../src/platform/identity/admin";
import {
  assertCanCreateAt, assertRowAccess, can, ForbiddenError, hasGroup, selectScoped, type Ctx,
} from "../src/platform/security/authorize";
import base from "../modules/base/manifest";
import { closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

// A tiny outlet-aware app: sales belong to an outlet, and its groups can be given for one outlet or region only.
const retail = defineModule({
  name: "retail", version: "1.0.0", label: "Retail", category: "t", depends: ["base"],
  entities: { "retail.sale": { table: "test_sale", outletColumn: "outlet_id" } },
  groups: [
    { key: "retail.cashier", label: "Retail: Cashier", implies: ["base.user"], scopable: true },
    { key: "retail.manager", label: "Retail: Manager", implies: ["retail.cashier"], scopable: true },
  ],
  acl: [
    { group: "retail.cashier", entity: "retail.sale", read: true, create: true },
    { group: "retail.manager", entity: "retail.sale", read: true, create: true, write: true, delete: true },
  ],
  roles: [
    { name: "Retail Cashier", groups: ["retail.cashier"] },
    { name: "Retail Manager", groups: ["retail.manager"] },
  ],
});
const cat = buildCatalogue([base, retail]);

let t: string;
let hq: string, north: string, n1: string, n2: string, south: string, s1: string;
let owner: Ctx, ann: Ctx, ben: Ctx, cat_: Ctx, dan: Ctx;
const sale: Record<string, string> = {};

const sales = async (c: Ctx) => (await withTenant(t, (tx) => selectScoped<{ note: string }>(tx, c, cat, "retail.sale"))).map((r) => r.note).sort();
const roleId = async (name: string) => (await listRoles(owner)).find((r) => r.name === name)!.id;

beforeAll(async () => {
  await freshDb();
  await withAdmin((tx) =>
    tx.query(`
      DROP TABLE IF EXISTS test_sale;
      CREATE TABLE test_sale (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
        outlet_id uuid NOT NULL,
        UNIQUE (tenant_id, id),
        FOREIGN KEY (tenant_id, outlet_id) REFERENCES outlet (tenant_id, id),
        note text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now());
      ALTER TABLE test_sale ENABLE ROW LEVEL SECURITY;
      ALTER TABLE test_sale FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant_isolation ON test_sale USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant());`),
  );
  t = await newTenant("scope");
  await installModules(t, cat, ["retail"]);
  owner = await newUser(t, "olive", "Owner");

  hq = await withTenant(t, rootOutletId);
  north = await createOutlet(owner, { parentId: hq, kind: "region", name: "North" });
  n1 = await createOutlet(owner, { parentId: north, kind: "outlet", name: "North 1", code: "n1" });
  n2 = await createOutlet(owner, { parentId: north, kind: "outlet", name: "North 2" });
  south = await createOutlet(owner, { parentId: hq, kind: "region", name: "South" });
  s1 = await createOutlet(owner, { parentId: south, kind: "outlet", name: "South 1" });

  for (const [name, outlet] of Object.entries({ HQ: hq, N1: n1, N2: n2, S1: s1 })) {
    const r = await withTenant(t, (tx) => tx.query("INSERT INTO test_sale (tenant_id, outlet_id, note) VALUES ($1,$2,$3) RETURNING id", [t, outlet, name]));
    sale[name] = r.rows[0].id;
  }

  ann = await newUser(t, "ann");
  ben = await newUser(t, "ben");
  cat_ = await newUser(t, "cat");
  dan = await newUser(t, "dan");
  await setUserRoles(owner, ann.userId, [{ roleId: await roleId("Retail Cashier"), scopeId: n1 }]);
  await setUserRoles(owner, ben.userId, [{ roleId: await roleId("Retail Manager"), scopeId: north }]);
  await setUserRoles(owner, cat_.userId, [await roleId("Retail Cashier")]);
  await setUserRoles(owner, dan.userId, [{ roleId: await roleId("Retail Cashier"), scopeId: s1 }]);
});
afterAll(closePools);

describe("organisation tree", () => {
  it("starts with one company root and lists the tree in order", async () => {
    const rows = await listOutlets(owner);
    expect(rows.slice(1).map((r) => `${"-".repeat(r.depth)}${r.name}`)).toEqual(["-North", "--North 1", "--North 2", "-South", "--South 1"]);
    expect(rows[0]).toMatchObject({ kind: "company", parentId: null, depth: 0 });
    expect(rows.find((r) => r.name === "North 1")).toMatchObject({ code: "N1", kind: "outlet", depth: 2 });
  });

  it("outlets are leaves; codes are unique; names are required", async () => {
    await expect(createOutlet(owner, { parentId: n1, kind: "outlet", name: "Nope" })).rejects.toThrow(/can't contain/);
    await expect(createOutlet(owner, { parentId: north, kind: "outlet", name: "Dup", code: "N1" })).rejects.toThrow(/already used/);
    await expect(createOutlet(owner, { parentId: north, kind: "outlet", name: " " })).rejects.toBeInstanceOf(OrgError);
  });

  it("the company can't be switched off; a place with active children can't either", async () => {
    await expect(updateOutlet(owner, hq, { isActive: false })).rejects.toThrow(/company itself/);
    await expect(updateOutlet(owner, north, { isActive: false })).rejects.toThrow(/inside it first/);
    const tmp = await createOutlet(owner, { parentId: north, kind: "outlet", name: "Temp" });
    await updateOutlet(owner, tmp, { isActive: false });
    await expect(createOutlet(owner, { parentId: tmp, kind: "outlet", name: "x" })).rejects.toBeInstanceOf(OrgError);
    await updateOutlet(owner, tmp, { isActive: true });
  });

  it("only outlet admins change the tree; role managers may look", async () => {
    await expect(createOutlet(ann, { parentId: hq, kind: "region", name: "Hack" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listOutlets(ann)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("rows are limited to the outlets a role is assigned to", () => {
  it("cashier at one outlet sees that outlet only", async () => {
    expect(await sales(ann)).toEqual(["N1"]);
    expect(await sales(dan)).toEqual(["S1"]);
  });

  it("manager at a region sees every outlet inside it", async () => {
    expect(await sales(ben)).toEqual(["N1", "N2"]);
  });

  it("company-wide sees everything, including head office rows", async () => {
    expect(await sales(cat_)).toEqual(["HQ", "N1", "N2", "S1"]);
  });

  it("creating is allowed only where the permission is held", async () => {
    const at = (c: Ctx, outlet: string | null) => withTenant(t, (tx) => assertCanCreateAt(tx, c, cat, "retail.sale", outlet));
    await at(ann, n1);
    await expect(at(ann, n2)).rejects.toBeInstanceOf(ForbiddenError);
    await at(ben, n2);
    await expect(at(ben, s1)).rejects.toBeInstanceOf(ForbiddenError);
    await at(cat_, hq);
    await expect(at(cat_, null)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("changes follow the same limits", async () => {
    const write = (c: Ctx, id: string) => withTenant(t, (tx) => assertRowAccess(tx, c, cat, "retail.sale", "write", id));
    await write(ben, sale.N2!);
    await expect(write(ben, sale.S1!)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(write(ann, sale.N1!)).rejects.toBeInstanceOf(ForbiddenError); // cashiers have no write permission at all
  });

  it("each permission is scoped separately: read everywhere, change only where managing", async () => {
    const eve = await newUser(t, "eve");
    await setUserRoles(owner, eve.userId, [await roleId("Retail Cashier"), { roleId: await roleId("Retail Manager"), scopeId: n1 }]);
    expect(await sales(eve)).toEqual(["HQ", "N1", "N2", "S1"]);
    const write = (id: string) => withTenant(t, (tx) => assertRowAccess(tx, eve, cat, "retail.sale", "write", id));
    await write(sale.N1!);
    await expect(write(sale.N2!)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("two assignments of different places add up", async () => {
    const fay = await newUser(t, "fay");
    const cashier = await roleId("Retail Cashier");
    await setUserRoles(owner, fay.userId, [{ roleId: cashier, scopeId: n1 }, { roleId: cashier, scopeId: s1 }]);
    expect(await sales(fay)).toEqual(["N1", "S1"]);
  });

  it("a person with no assignment sees nothing", async () => {
    const gus = await newUser(t, "gus");
    await expect(sales(gus)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("company-level permissions ignore outlet scope", () => {
  it("giving the Owner role for one outlet does not make someone an administrator", async () => {
    const hal = await newUser(t, "hal");
    await setUserRoles(owner, hal.userId, [{ roleId: await roleId("Owner"), scopeId: n1 }]);
    expect(await withTenant(t, (tx) => hasGroup(tx, hal.userId, "base.apps_admin"))).toBe(false);
    expect(await withTenant(t, (tx) => hasGroup(tx, hal.userId, "base.security_admin"))).toBe(false);
  });

  it("scoped assignments don't count as an administrator for the last-admin guard", async () => {
    const only = await newTenant("guard");
    const o = await newUser(only, "solo", "Owner");
    const ownerRole = (await listRoles(o)).find((r) => r.name === "Owner")!.id;
    const other = await newUser(only, "other");
    const place = await createOutlet(o, { parentId: await withTenant(only, rootOutletId), kind: "region", name: "R" });
    await setUserRoles(o, other.userId, [{ roleId: ownerRole, scopeId: place }]);
    await expect(setUserRoles(o, o.userId, [])).rejects.toThrow(/nobody who can/);
  });
});

describe("assigning scoped roles", () => {
  it("shows the place next to each role", async () => {
    const u = (await listUsers(owner)).find((x) => x.name === "ben")!;
    expect(u.roles).toEqual([expect.objectContaining({ name: "Retail Manager", scopeName: "North" })]);
  });

  it("the whole company is stored as no scope; duplicates collapse; bad places are refused", async () => {
    const ivy = await newUser(t, "ivy");
    const cashier = await roleId("Retail Cashier");
    await setUserRoles(owner, ivy.userId, [{ roleId: cashier, scopeId: hq }, cashier]);
    const rows = await withTenant(t, async (tx) => (await tx.query("SELECT scope_id, scope_type FROM user_role WHERE user_id=$1", [ivy.userId])).rows);
    expect(rows).toEqual([{ scope_id: null, scope_type: "company" }]);

    await expect(setUserRoles(owner, ivy.userId, [{ roleId: cashier, scopeId: "00000000-0000-0000-0000-000000000000" }])).rejects.toThrow(/no longer exists/);
    const off = await createOutlet(owner, { parentId: south, kind: "outlet", name: "Closed" });
    await updateOutlet(owner, off, { isActive: false });
    await expect(setUserRoles(owner, ivy.userId, [{ roleId: cashier, scopeId: off }])).rejects.toThrow(/switched off/);
  });

  it("scoped permissions work after being checked with can()", async () => {
    expect(await withTenant(t, (tx) => can(tx, ann, cat, "retail.sale", "read"))).toBe(true);
    expect(await withTenant(t, (tx) => can(tx, ann, cat, "retail.sale", "delete"))).toBe(false);
  });
});

describe("catalogue safety", () => {
  it("rejects a scopable group on an entity that has no outlet column", () => {
    const bad = defineModule({
      name: "bad", version: "1.0.0", label: "Bad", category: "t", depends: ["base"],
      entities: { "bad.thing": { table: "note" } },
      groups: [{ key: "bad.user", label: "Bad", implies: ["base.user"], scopable: true }],
      acl: [{ group: "bad.user", entity: "bad.thing", read: true }],
    });
    expect(() => buildCatalogue([base, bad])).toThrow(/no outletColumn/);
  });
});
