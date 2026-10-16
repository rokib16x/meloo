import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock, scanLookup } from "../modules/inventory/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, nobody: Ctx, flour: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("scan");
  await installModules(t, catalogue, ["inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Inventory Manager", "Products Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  const main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  flour = (await createProduct(boss, { sku: "FLR-1", name: "Flour", uomId: u.kg!, barcode: "8901234567890", tracking: "lot_expiry" })).id;
  await receiveStock(boss, { productId: flour, toLocationId: main, qty: "30", unitCost: "10", lotCode: "B-100", expiryDate: "2030-01-01" });
  await receiveStock(boss, { productId: flour, toLocationId: main, qty: "20", unitCost: "10", lotCode: "B-200", expiryDate: "2031-01-01" });
});
afterAll(closePools);

describe("barcode lookup", () => {
  it("finds a product by barcode or code and totals every batch", async () => {
    for (const c of ["8901234567890", "flr-1", " FLR-1 "]) {
      const r = await scanLookup(boss, c);
      expect(r).toMatchObject({ kind: "product", name: "Flour", total: "50.000000" });
      expect(r!.stock).toHaveLength(2);
    }
  });
  it("finds a batch by its number and shows only that batch", async () => {
    const r = await scanLookup(boss, "b-200");
    expect(r).toMatchObject({ kind: "lot", lot_code: "B-200", expiry_date: "2031-01-01", total: "20.000000" });
    expect(r!.stock).toHaveLength(1);
  });
  it("returns nothing for an unknown or empty code and refuses people without access", async () => {
    expect(await scanLookup(boss, "0000")).toBeNull();
    expect(await scanLookup(boss, "  ")).toBeNull();
    await expect(scanLookup(nobody, "FLR-1")).rejects.toBeInstanceOf(ForbiddenError);
  });
});
