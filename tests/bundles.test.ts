import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyBundle, appliedBundles, planBundle } from "../src/bundles/apply";
import { BUNDLES, getBundle } from "../src/bundles";
import { listProducts } from "../modules/catalog/service";
import { listTables } from "../modules/restaurant/service";
import { listPrescriptions } from "../modules/pharmacy/service";
import { franchiseReport } from "../modules/chain/service";
import { listProjects } from "../modules/interior/service";
import { listBarcodes } from "../modules/retail/service";
import { listContracts } from "../modules/coldstorage/service";
import { listSalesOrders } from "../modules/sales/service";
import { createRole, listGroups, listRoles, setUserRoles } from "../src/platform/identity/admin";
import { getStates } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

const company = async (slug: string): Promise<{ t: string; owner: Ctx }> => {
  const t = await newTenant(slug);
  return { t, owner: await newUser(t, "owner", "Owner") };
};
const today = new Date().toISOString().slice(0, 10);

beforeAll(freshDb);
afterAll(closePools);

describe("the bundle list", () => {
  it("only names apps and roles that exist", async () => {
    const t = await newTenant("catalog-check");
    const owner = await newUser(t, "o", "Owner");
    for (const b of BUNDLES) {
      for (const m of b.modules) expect(catalogue.get(m), `${b.id}: unknown app ${m}`).toBeTruthy();
      const plan = await planBundle(t, b.id);
      expect(plan.conflicts, `${b.id} conflicts`).toEqual([]);
      expect(plan.install.length).toBeGreaterThan(0);
    }
    void owner;
    expect(new Set(BUNDLES.map((b) => b.id)).size).toBe(BUNDLES.length);
    expect(getBundle("nope")).toBeUndefined();
  });
});

describe("setting up a business type", () => {
  it("restaurant: apps, roles and a working menu in one go", async () => {
    const { t, owner } = await company("resto");
    const plan = await planBundle(t, "restaurant");
    expect(plan.install).toEqual(expect.arrayContaining(["Restaurant", "Point of sale", "Inventory", "Accounting"]));
    const r = await applyBundle(t, "restaurant", { actorId: owner.userId, withDemo: true });
    expect(r).toMatchObject({ demo: "ran", rolesSkipped: false });
    expect(r.installed).toEqual(expect.arrayContaining(["Restaurant", "Restaurant + Inventory"]));
    const states = await withTenant(t, getStates);
    expect(states.get("restaurant_stock")).toBe("installed");
    expect((await listTables(owner)).map((x) => x.name)).toEqual(["T1", "T2", "T3", "T4", "T5", "T6"]);
    expect((await listProducts(owner, { pageSize: 100 })).rows.length).toBeGreaterThanOrEqual(10);
    expect(await appliedBundles(t)).toEqual([{ bundle: "restaurant", with_demo: true }]);
  });

  it("a second run installs nothing new and doesn't repeat the sample data", async () => {
    const { t, owner } = await company("twice");
    await applyBundle(t, "cafe", { actorId: owner.userId, withDemo: true });
    const again = await applyBundle(t, "cafe", { actorId: owner.userId, withDemo: true });
    expect(again).toMatchObject({ installed: [], demo: "already" });
    const n = (await listProducts(owner, { pageSize: 200 })).rows.length;
    expect(n).toBeGreaterThan(8);
  });

  it("without sample data the company starts empty", async () => {
    const { t, owner } = await company("empty");
    const r = await applyBundle(t, "supershop", { actorId: owner.userId });
    expect(r.demo).toBe("skipped");
    expect((await listProducts(owner)).rows).toEqual([]);
    expect(await appliedBundles(t)).toEqual([{ bundle: "supershop", with_demo: false }]);
    // The roles are given, so the owner can start adding things at once.
    await expect(listBarcodes(owner)).resolves.toEqual([]);
  });

  it("supershop sample data: products with barcodes, a carton barcode, and price lists", async () => {
    const { t, owner } = await company("shop");
    await applyBundle(t, "supershop", { actorId: owner.userId, withDemo: true });
    expect((await listProducts(owner, { pageSize: 100 })).rows.length).toBe(12);
    expect((await listBarcodes(owner)).map((b) => b.code).sort()).toEqual(["8901000200017", "8901000200024"]);
  });

  it("pharmacy sample data: a prescription, with batches and schedules", async () => {
    const { t, owner } = await company("pharma");
    await applyBundle(t, "pharmacy", { actorId: owner.userId, withDemo: true });
    const rx = await listPrescriptions(owner);
    expect(rx).toHaveLength(1);
    expect(rx[0]).toMatchObject({ state: "active", patient_name: "Rafiq Ahmed" });
  });

  it("chain sample data: outlets, franchise terms and sales to report on", async () => {
    const { t, owner } = await company("chainco");
    await applyBundle(t, "chain", { actorId: owner.userId, withDemo: true });
    const r = await franchiseReport(owner, { from: today, to: today });
    expect(r.rows.map((x) => x.outlet_name).sort()).toEqual(["Agrabad", "Airport", "Dhanmondi", "Gulshan"]);
    expect(Number(r.totals.net_sales)).toBeGreaterThan(0);
    expect(r.by_franchisee.map((f) => f.franchisee_name).sort()).toEqual(["Chattogram Eats", "Rahman Foods Ltd"]);
  });

  it("interior sample data: a project under way", async () => {
    const { t, owner } = await company("interiorco");
    await applyBundle(t, "interior", { actorId: owner.userId, withDemo: true });
    expect((await listProjects(owner)).map((p) => [p.name, p.status]).sort()).toEqual([["Banani duplex fit-out", "active"], ["Dhanmondi cafe fit-out", "quoted"]]);
  });

  it("cold chain sample data: contracts and a van", async () => {
    const { t, owner } = await company("coldco");
    await applyBundle(t, "coldchain", { actorId: owner.userId, withDemo: true });
    expect((await listContracts(owner)).length).toBe(2);
  });

  it("trading sample data: an open sales order", async () => {
    const { t, owner } = await company("tradeco");
    await applyBundle(t, "trading", { actorId: owner.userId, withDemo: true });
    expect((await listSalesOrders(owner)).rows.map((o) => o.status)).toEqual(["confirmed"]);
  });

  it("cafe sample data is usable", async () => {
    const { t, owner } = await company("cafeco");
    await applyBundle(t, "cafe", { actorId: owner.userId, withDemo: true });
    expect((await listTables(owner)).length).toBe(4);
  });
});

describe("who may set a company up", () => {
  it("needs the manage-apps permission", async () => {
    const { t, owner } = await company("guard");
    const nobody = await newUser(t, "nobody");
    await expect(applyBundle(t, "restaurant", { actorId: nobody.userId })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await withTenant(t, getStates)).get("restaurant")).toBeUndefined();
    void owner;
  });

  it("someone who manages apps but not roles gets the apps and no roles", async () => {
    const { t, owner } = await company("appsonly");
    const apps = await newUser(t, "apps");
    // Only the "manage apps" permission: no security or outlet administration.
    const group = (await listGroups(owner)).find((g) => g.key === "base.apps_admin")!;
    await createRole(owner, { name: "Apps only", groupIds: [group.id] });
    const role = (await listRoles(owner)).find((x) => x.name === "Apps only")!;
    await setUserRoles(owner, apps.userId, [role.id]);
    const r = await applyBundle(t, "trading", { actorId: apps.userId });
    expect(r.rolesSkipped).toBe(true);
    expect(r.rolesGiven).toEqual([]);
    expect(r.installed.length).toBeGreaterThan(0);
    await expect(applyBundle(t, "trading", { actorId: apps.userId, withDemo: true })).rejects.toThrow("Sample data needs the roles");
  });
});
