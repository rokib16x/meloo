import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { listLocations, type Location } from "../modules/inventory/service";
import { confirmPurchaseOrder, getPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { vendorPerformance } from "../modules/purchase_stock/performance";
import { createReceipt, validateReceipt } from "../modules/purchase_stock/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, nobody: Ctx, hq: string, main: Location, rice: string, fast: string, slow: string;
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("vendor");
  await installModules(t, catalogue, ["purchase", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Contacts Manager", "Products Manager", "Inventory Manager", "Purchasing Manager", "Goods Receiver"].map(id));
  nobody = await newUser(t, "nobody");
  hq = await withTenant(t, rootOutletId);
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
  const unit = (await listUnits(boss)).units[0]!.id;
  rice = (await createProduct(boss, { sku: "RICE", name: "Rice", uomId: unit, cost: "30", salePrice: "60" })).id;
  fast = (await createParty(boss, { name: "Fast Foods", isSupplier: true })).id;
  slow = (await createParty(boss, { name: "Slow Traders", isSupplier: true })).id;
});
afterAll(closePools);

/** Order 10 units with a promised date, then receive `got` of them today. */
async function order(supplier: string, expected: string | undefined, got: string) {
  const o = await confirmPurchaseOrder(boss, (await savePurchaseOrder(boss, { outletId: hq, supplierId: supplier, expectedDate: expected, lines: [{ productId: rice, qty: "10", unitCost: "30" }] })).id);
  const line = (await getPurchaseOrder(boss, o.id)).lines[0]!.id;
  const r = await createReceipt(boss, { orderId: o.id, locationId: main.id, lines: [{ orderLineId: line, qty: got }] });
  await validateReceipt(boss, r.id);
}

describe("vendor performance", () => {
  it("is empty until something has been received", async () => {
    expect(await vendorPerformance(boss)).toEqual([]);
  });

  it("counts orders that came in by the promised date, how late the others were, and how much of the quantity arrived", async () => {
    await order(fast, day(2), "10");   // on time, complete
    await order(fast, day(0), "10");   // promised today, came today: on time
    await order(fast, day(-3), "8");   // three days late, 8 of 10
    await order(slow, day(-5), "10");  // five days late
    await order(slow, day(-1), "5");   // a day late, half of it
    await order(slow, undefined, "10"); // no promise: counts for delivery and quantity, not for punctuality
    const rows = await vendorPerformance(boss);
    expect(rows.map((r) => r.supplier_name)).toEqual(["Fast Foods", "Slow Traders"]);
    expect(rows[0]).toMatchObject({ received_orders: 3, promised: 3, on_time: 2, on_time_pct: "67", avg_days_late: "3.0", fill_pct: "93" });
    expect(rows[1]).toMatchObject({ received_orders: 3, promised: 2, on_time: 0, on_time_pct: "0", avg_days_late: "3.0", fill_pct: "83" });
  });

  it("can be limited to recent orders and needs permission to read purchases", async () => {
    expect((await vendorPerformance(boss, { days: 30 })).length).toBe(2);
    await expect(vendorPerformance(nobody)).rejects.toThrow();
  });
});
