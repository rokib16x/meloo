import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { adjustStock, issueStock, listLocations, moveAnalysis, receiveStock, transferStock, createLocation } from "../modules/inventory/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, clerk: Ctx, nobody: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("moveanalysis");
  await installModules(t, catalogue, ["inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Inventory Manager", "Products Manager"].map(id));
  clerk = await newUser(t, "stan");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, clerk.userId, [id("Storekeeper")]);
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  const hq = await withTenant(t, rootOutletId);
  const main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
  const shelf = await createLocation(boss, { outletId: hq, name: "Shelf" });
  const flour = (await createProduct(boss, { sku: "FLR", name: "Flour", uomId: u.kg!, cost: "10" })).id;
  const sugar = (await createProduct(boss, { sku: "SGR", name: "Sugar", uomId: u.kg!, cost: "20" })).id;
  await receiveStock(boss, { productId: flour, toLocationId: main.id, qty: "100", unitCost: "10" });
  await receiveStock(boss, { productId: sugar, toLocationId: main.id, qty: "40", unitCost: "20" });
  await issueStock(boss, { productId: flour, fromLocationId: main.id, qty: "30" });
  await transferStock(boss, { productId: flour, fromLocationId: main.id, toLocationId: shelf.id, qty: "20" }); // internal: not counted
  await adjustStock(boss, { productId: sugar, locationId: main.id, countedQty: "35" }); // found 5 less
});
afterAll(closePools);

describe("stock movement analysis", () => {
  it("adds up what came in and went out per product, leaving internal moves out", async () => {
    const r = await moveAnalysis(boss, { by: "product" });
    expect(Object.fromEntries(r.map((x) => [x.label, [Number(x.received), Number(x.issued), Number(x.net)]]))).toEqual({ Flour: [100, 30, 70], Sugar: [40, 5, 35] });
    expect(r.find((x) => x.label === "Flour")).toMatchObject({ value_in: "1000.00", value_out: "300.00" });
  });

  it("groups by month, by the other side of the move and by location, and by recent days", async () => {
    const month = new Date().toISOString().slice(0, 7);
    expect((await moveAnalysis(boss, { by: "month" })).map((x) => [x.label, Number(x.received), Number(x.issued)])).toEqual([[month, 140, 35]]);
    const src = Object.fromEntries((await moveAnalysis(boss, { by: "source" })).map((x) => [x.label, [Number(x.received), Number(x.issued)]]));
    expect(src.supplier).toEqual([140, 0]);
    expect(src.customer).toEqual([0, 30]);
    expect((await moveAnalysis(boss, { by: "location" })).map((x) => x.label)).toContain("Main stock");
    expect((await moveAnalysis(boss, { by: "product", days: 1 })).length).toBe(2);
  });

  it("hides values from people who may not see costs and refuses people without access", async () => {
    expect((await moveAnalysis(clerk, { by: "product" })).every((x) => x.value_in === null && x.value_out === null)).toBe(true);
    await expect(moveAnalysis(nobody, { by: "product" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
