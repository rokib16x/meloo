import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { confirmPurchaseOrder, listPurchaseOrders, purchaseReport, savePurchaseOrder } from "../modules/purchase/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, nobody: Ctx, hq: string, a: string, b: string, p1: string, p2: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("purrep");
  await installModules(t, catalogue, ["purchase", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Purchasing Manager", "Inventory Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
  hq = await withTenant(t, rootOutletId);
  a = (await createParty(boss, { name: "Alpha Supply", isSupplier: true })).id;
  b = (await createParty(boss, { name: "Beta Supply", isSupplier: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  p1 = (await createProduct(boss, { sku: "P1", name: "Flour", uomId: u.pcs!, kind: "goods" })).id;
  p2 = (await createProduct(boss, { sku: "P2", name: "Oil", uomId: u.pcs!, kind: "goods" })).id;
});
afterAll(closePools);

describe("purchase reports and list filters", () => {
  it("adds up firm orders by supplier, product, buyer and month, and leaves requests out", async () => {
    const mk = (supplierId: string, lines: { productId: string; qty: string; unitCost: string }[]) => savePurchaseOrder(boss, { outletId: hq, supplierId, lines });
    await confirmPurchaseOrder(boss, (await mk(a, [{ productId: p1, qty: "3", unitCost: "100" }, { productId: p2, qty: "5", unitCost: "10" }])).id);
    await confirmPurchaseOrder(boss, (await mk(b, [{ productId: p2, qty: "10", unitCost: "10" }])).id);
    await mk(b, [{ productId: p1, qty: "9", unitCost: "100" }]); // still a request

    expect((await purchaseReport(boss, { by: "supplier" })).map((r) => [r.label, r.orders, r.net])).toEqual([["Alpha Supply", 1, "350.00"], ["Beta Supply", 1, "100.00"]]);
    const byProduct = await purchaseReport(boss, { by: "product" });
    expect(byProduct.map((r) => [r.label, r.orders, Number(r.qty), r.net])).toEqual([["Flour", 1, 3, "300.00"], ["Oil", 2, 15, "150.00"]]);
    const buyers = await purchaseReport(boss, { by: "buyer" });
    expect(buyers[0]).toMatchObject({ orders: 2, net: "450.00" });
    expect((await purchaseReport(boss, { by: "month", days: 30 }))[0]!.net).toBe("450.00");
  });

  it("filters the list by several statuses", async () => {
    expect((await listPurchaseOrders(boss, { statuses: ["draft"] })).total).toBe(1);
    expect((await listPurchaseOrders(boss, { statuses: ["confirmed", "received"] })).total).toBe(2);
    expect((await listPurchaseOrders(boss, {})).total).toBe(3);
  });

  it("refuses people without access", async () => {
    await expect(purchaseReport(nobody, { by: "supplier" })).rejects.toThrow();
  });
});
