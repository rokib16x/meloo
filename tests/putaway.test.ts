import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCategory, createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { createLocation, listLocations, receiveStock, stockReport } from "../modules/inventory/service";
import { addPutawayRule, deletePutawayRule, listPutawayRules } from "../modules/inventory/putaway";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, keeper: Ctx, dock: string, cold: string, dry: string, deep: string, hq: string;
let fries: string, rice: string, soap: string, frozen: string;
const at = async (productId: string, locationId: string) => (await stockReport(boss, { productId, locationId })).reduce((n, r) => n + Number(r.qty), 0);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("putaway");
  await installModules(t, catalogue, ["inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Inventory Manager", "Contacts Manager"].map(id));
  keeper = await newUser(t, "kim");
  await setUserRoles(boss, keeper.userId, [id("Storekeeper")]);
  hq = await withTenant(t, rootOutletId);
  dock = (await createLocation(boss, { outletId: hq, name: "Receiving dock" })).id;
  cold = (await createLocation(boss, { outletId: hq, name: "Cold room" })).id;
  dry = (await createLocation(boss, { outletId: hq, name: "Dry store" })).id;
  deep = (await createLocation(boss, { outletId: hq, name: "Deep freezer" })).id;
  frozen = (await createCategory(boss, "Frozen")).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  fries = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, categoryId: frozen, cost: "100", salePrice: "200" })).id;
  rice = (await createProduct(boss, { sku: "RICE", name: "Rice", uomId: u.kg!, cost: "50", salePrice: "70" })).id;
  soap = (await createProduct(boss, { sku: "SOAP", name: "Soap", uomId: u.kg!, cost: "10", salePrice: "20" })).id;
});
afterAll(closePools);

describe("putaway rules", () => {
  it("send received goods on to the place for what they are: product first, then category, then everything", async () => {
    await addPutawayRule(boss, { fromLocationId: dock, toLocationId: dry });
    await addPutawayRule(boss, { fromLocationId: dock, categoryId: frozen, toLocationId: cold });
    await addPutawayRule(boss, { fromLocationId: dock, productId: fries, toLocationId: deep });
    await receiveStock(boss, { productId: fries, toLocationId: dock, qty: "10" });
    await receiveStock(boss, { productId: rice, toLocationId: dock, qty: "5" });
    expect([await at(fries, deep), await at(fries, dock), await at(rice, dry), await at(rice, dock)]).toEqual([10, 0, 5, 0]);
    await deletePutawayRule(boss, (await listPutawayRules(boss)).find((r) => r.product_id === fries)!.id);
    await receiveStock(boss, { productId: fries, toLocationId: dock, qty: "4" });
    expect(await at(fries, cold)).toBe(4);
  });

  it("can be skipped on request and do nothing where there is no rule", async () => {
    await receiveStock(boss, { productId: soap, toLocationId: dock, qty: "3", putaway: false });
    expect(await at(soap, dock)).toBe(3);
    await receiveStock(boss, { productId: rice, toLocationId: cold, qty: "2" });
    expect(await at(rice, cold)).toBe(2);
  });

  it("refuse loops, duplicates, mixed ownership and people who are not managers", async () => {
    await expect(addPutawayRule(boss, { fromLocationId: dry, toLocationId: dock })).rejects.toThrow(/back and forth/);
    await expect(addPutawayRule(boss, { fromLocationId: dock, toLocationId: dry })).rejects.toThrow(/already a rule/);
    await expect(addPutawayRule(boss, { fromLocationId: dock, toLocationId: dock })).rejects.toBeInstanceOf(UserError);
    const client = (await createParty(boss, { name: "Client Co", isCustomer: true })).id;
    const theirs = (await createLocation(boss, { outletId: hq, name: "Client room", ownerPartyId: client })).id;
    await expect(addPutawayRule(boss, { fromLocationId: cold, toLocationId: theirs })).rejects.toThrow(/mixed/);
    await expect(addPutawayRule(keeper, { fromLocationId: cold, toLocationId: deep })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listPutawayRules(keeper)).length).toBeGreaterThan(0);
    expect((await listLocations(boss)).length).toBeGreaterThan(4);
  });
});
