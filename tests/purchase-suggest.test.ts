import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { setReorderPoint } from "../modules/inventory/service";
import { draftSuggestedOrders, suggestOrders } from "../modules/purchase_stock/suggest";
import { listPurchaseOrders, listVendorPrices, removeVendorPrice, setVendorPrice } from "../modules/purchase/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, reader: Ctx, hq: string;
let p1: string, p2: string, p3: string, a: string, b: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("sug");
  await installModules(t, catalogue, ["purchase", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Inventory Manager", "Purchasing Manager"].map(id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [id("Purchasing Reader"), id("Inventory Reader")]);
  hq = await withTenant(t, rootOutletId);
  const unit = (await listUnits(boss)).units[0]!.id;
  [p1, p2, p3] = await Promise.all(["P1", "P2", "P3"].map(async (s) => (await createProduct(boss, { sku: s, name: `Item ${s}`, uomId: unit })).id)) as [string, string, string];
  a = (await createParty(boss, { name: "Supplier A", isSupplier: true })).id;
  b = (await createParty(boss, { name: "Supplier B", isSupplier: true })).id;
  await setReorderPoint(boss, { productId: p1, minQty: "10", reorderQty: "50" });
  await setReorderPoint(boss, { productId: p2, minQty: "5" });
  await setReorderPoint(boss, { productId: p3, minQty: "1" });
});
afterAll(closePools);

describe("suggested purchase orders", () => {
  it("picks the cheapest supplier for the quantity, and says which products have none", async () => {
    await setVendorPrice(boss, { supplierId: a, productId: p1, price: "8" });
    await setVendorPrice(boss, { supplierId: b, productId: p1, minQty: "100", price: "7" }); // cheaper, but not reached at 50
    await setVendorPrice(boss, { supplierId: b, productId: p2, price: "3", leadDays: 2 });
    const s = await suggestOrders(boss);
    expect(s.map((g) => g.supplier_name)).toEqual(["Supplier A", "Supplier B", null]);
    expect(s[0]!.lines).toEqual([expect.objectContaining({ sku: "P1", qty: "50", unit_cost: "8.0000" })]);
    expect(s[1]!.lines).toEqual([expect.objectContaining({ sku: "P2", qty: "5", unit_cost: "3.0000" })]); // short by 5, no set quantity
    expect(s[2]!.lines.map((l) => l.sku)).toEqual(["P3"]);
  });

  it("drafts one order per chosen supplier, and only managers set prices", async () => {
    expect(await draftSuggestedOrders(boss, { outletId: hq, supplierIds: [a] })).toEqual({ orders: 1 });
    const orders = (await listPurchaseOrders(boss)).rows;
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ status: "draft", supplier_id: a });
    await expect(draftSuggestedOrders(boss, { outletId: hq, supplierIds: [] })).rejects.toThrow(/at least one/);
    await expect(setVendorPrice(reader, { supplierId: a, productId: p3, price: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    const prices = await listVendorPrices(reader, p1);
    expect(prices).toHaveLength(2);
    await removeVendorPrice(boss, prices[0]!.id);
    expect(await listVendorPrices(boss, p1)).toHaveLength(1);
  });
});
