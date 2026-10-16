import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postInvoice } from "../modules/billing/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { listLocations, type Location } from "../modules/inventory/service";
import { billPurchaseOrder } from "../modules/purchase_billing/service";
import { purchaseToBill } from "../modules/purchase_billing/review";
import { confirmPurchaseOrder, getPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { createReceipt, validateReceipt } from "../modules/purchase_stock/service";
import { invoiceSalesOrder } from "../modules/sales_billing/service";
import { salesToInvoice } from "../modules/sales_billing/review";
import { confirmSalesOrder, getSalesOrder, saveSalesOrder } from "../modules/sales/service";
import { createDelivery, validateDelivery } from "../modules/sales_stock/service";
import { receiveStock } from "../modules/inventory/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, nobody: Ctx, hq: string, main: Location, customer: string, supplier: string, wings: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("review");
  await installModules(t, catalogue, ["purchase", "sales", "inventory", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const all = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Products Manager", "Inventory Manager", "Purchasing Manager", "Sales Manager", "Billing Manager", "Deliverer", "Goods Receiver"].map((n) => all.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
  hq = await withTenant(t, rootOutletId);
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
  customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  supplier = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  wings = (await createProduct(boss, { sku: "WNG", name: "Wings", uomId: u.kg!, cost: "80", salePrice: "150" })).id;
});
afterAll(closePools);

describe("what is delivered but not invoiced, and received but not billed", () => {
  it("lists a delivery until it is invoiced", async () => {
    await receiveStock(boss, { productId: wings, toLocationId: main.id, qty: "100", unitCost: "80" });
    const so = (await confirmSalesOrder(boss, (await saveSalesOrder(boss, { outletId: hq, customerId: customer, lines: [{ productId: wings, qty: "10", unitPrice: "150", discountPct: "10" }] })).id)).id;
    expect((await salesToInvoice(boss)).rows).toEqual([]); // nothing delivered yet
    const line = (await getSalesOrder(boss, so)).lines[0]!.id;
    await validateDelivery(boss, (await createDelivery(boss, { orderId: so, locationId: main.id, lines: [{ orderLineId: line, qty: "4" }] })).id);
    const r = await salesToInvoice(boss);
    expect(r.rows.map((x) => [x.party_name, x.to_bill, x.billed_early])).toEqual([["Star Kebab", "540.00", "0.00"]]); // 4 x 150 less 10%
    expect(r.total).toBe("540.00");
    await postInvoice(boss, (await invoiceSalesOrder(boss, so)).id);
    expect((await salesToInvoice(boss)).rows).toEqual([]);
  });

  it("lists goods received until they are billed", async () => {
    const po = (await confirmPurchaseOrder(boss, (await savePurchaseOrder(boss, { outletId: hq, supplierId: supplier, lines: [{ productId: wings, qty: "50", unitCost: "80" }] })).id)).id;
    expect((await purchaseToBill(boss)).rows).toEqual([]);
    const line = (await getPurchaseOrder(boss, po)).lines[0]!.id;
    await validateReceipt(boss, (await createReceipt(boss, { orderId: po, locationId: main.id, lines: [{ orderLineId: line, qty: "30" }] })).id);
    const r = await purchaseToBill(boss);
    expect(r.rows.map((x) => [x.party_name, x.to_bill])).toEqual([["Frost Imports", "2400.00"]]);
    expect(r.total).toBe("2400.00");
    await postInvoice(boss, (await billPurchaseOrder(boss, po)).id);
    expect((await purchaseToBill(boss)).rows).toEqual([]);
  });

  it("refuses people who may not read orders", async () => {
    await expect(salesToInvoice(nobody)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(purchaseToBill(nobody)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
