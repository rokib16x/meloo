import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { adjustStock, issueSerials, issueStock, listLocations, receiveSerials, receiveStock, stockReport } from "../modules/inventory/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, main: string, phone: string;
const serialsHere = async () => (await stockReport(boss, { productId: phone })).map((r) => r.lot_code).sort();

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("serial");
  await installModules(t, catalogue, ["inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Inventory Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  const unit = (await listUnits(boss)).units.find((u) => u.name === "pcs")!.id;
  phone = (await createProduct(boss, { sku: "PH", name: "Phone", uomId: unit, cost: "100", salePrice: "150", tracking: "serial" })).id;
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
});
afterAll(closePools);

describe("serial numbers", () => {
  it("receive one unit per number, refuse duplicates and bulk quantities", async () => {
    await expect(receiveStock(boss, { productId: phone, toLocationId: main, qty: "2", lotCode: "S1" })).rejects.toThrow(/one unit/);
    await expect(receiveSerials(boss, { productId: phone, toLocationId: main, serials: ["A", "B", "A"] })).rejects.toThrow(/twice/);
    expect(await receiveSerials(boss, { productId: phone, toLocationId: main, serials: ["S1", "S2", "S3"], unitCost: "100" })).toEqual({ received: 3 });
    await expect(receiveSerials(boss, { productId: phone, toLocationId: main, serials: ["S4", "S2"] })).rejects.toThrow(/already in stock/);
    expect(await serialsHere()).toEqual(["S1", "S2", "S3"]); // the failed list brought in nothing, not even S4
  });

  it("issue by number, and a returned number can come back", async () => {
    expect(await issueSerials(boss, { productId: phone, locationId: main, serials: ["S2"] })).toEqual({ issued: 1 });
    await expect(issueSerials(boss, { productId: phone, locationId: main, serials: ["S2"] })).rejects.toThrow(/isn't in/);
    expect(await serialsHere()).toEqual(["S1", "S3"]);
    await receiveSerials(boss, { productId: phone, toLocationId: main, serials: ["S2"] }); // brought back by the customer
    expect(await serialsHere()).toEqual(["S1", "S2", "S3"]);
  });

  it("are counted as 0 or 1, and plain issues take whole units", async () => {
    const lot = (await stockReport(boss, { productId: phone })).find((r) => r.lot_code === "S3")!.lot_id!;
    await expect(adjustStock(boss, { productId: phone, locationId: main, lotId: lot, countedQty: "2" })).rejects.toThrow(/0 or 1/);
    await issueStock(boss, { productId: phone, fromLocationId: main, qty: "2" });
    expect((await serialsHere()).length).toBe(1);
  });
});
