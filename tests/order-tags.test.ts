import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDimensionValue, getMove, listDimensions, listMoves, profitByTag } from "../modules/accounting/service";
import { postInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations } from "../modules/inventory/service";
import { billPurchaseOrder } from "../modules/purchase_billing/service";
import { confirmPurchaseOrder, getPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { createReceipt, validateReceipt } from "../modules/purchase_stock/service";
import { invoiceSalesOrder } from "../modules/sales_billing/service";
import { confirmSalesOrder, getSalesOrder, saveSalesOrder } from "../modules/sales/service";
import { createDelivery, validateDelivery } from "../modules/sales_stock/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules, upgradeModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, hq: string, dim: string, trading: string;
const year = new Date().getFullYear();
const range = { from: `${year}-01-01`, to: `${year}-12-31` };

beforeAll(async () => {
  await freshDb();
  t = await newTenant("tags");
  await installModules(t, catalogue, ["purchase", "sales", "inventory", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Products Manager", "Inventory Manager", "Purchasing Manager", "Sales Manager", "Billing Manager", "Deliverer", "Goods Receiver"].map((n) => roles.find((r) => r.name === n)!.id));
  hq = await withTenant(t, rootOutletId);
  dim = (await listDimensions(boss)).find((d) => d.key === "business_line")!.id;
  trading = (await addDimensionValue(boss, { dimensionKey: "business_line", code: "TRD", name: "Trading" })).id;
});
afterAll(closePools);

describe("tags on orders", () => {
  it("follow goods into the books and onto invoices and bills", async () => {
    const main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
    const supplier = (await createParty(boss, { name: "Frost", isSupplier: true })).id;
    const customer = (await createParty(boss, { name: "Star", isCustomer: true })).id;
    const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
    const p = (await createProduct(boss, { sku: "F", name: "Fries", uomId: u.kg!, cost: "50", salePrice: "100" })).id;
    const tags = { [dim]: trading };

    const po = await confirmPurchaseOrder(boss, (await savePurchaseOrder(boss, { outletId: hq, supplierId: supplier, tags, lines: [{ productId: p, qty: "10", unitCost: "50", taxRate: "15" }] })).id);
    expect((await getPurchaseOrder(boss, po.id)).tags).toEqual(tags);
    const lineId = (await getPurchaseOrder(boss, po.id)).lines[0]!.id;
    await validateReceipt(boss, (await createReceipt(boss, { orderId: po.id, locationId: main.id, lines: [{ orderLineId: lineId, qty: "10" }] })).id);
    const stockEntry = (await listMoves(boss, { pageSize: 50 })).rows.find((m) => m.source_type === "stock_move")!;
    expect((await getMove(boss, stockEntry.id)).lines.every((l) => l.tags.some((x) => x.value === "Trading"))).toBe(true);
    const bill = await postInvoice(boss, (await billPurchaseOrder(boss, po.id)).id);
    expect((await getMove(boss, bill.move_id!)).lines.every((l) => l.tags.some((x) => x.value === "Trading"))).toBe(true);

    const so = await confirmSalesOrder(boss, (await saveSalesOrder(boss, { outletId: hq, customerId: customer, tags, lines: [{ productId: p, qty: "4", unitPrice: "100", taxRate: "15" }] })).id);
    const sl = (await getSalesOrder(boss, so.id)).lines[0]!.id;
    await validateDelivery(boss, (await createDelivery(boss, { orderId: so.id, locationId: main.id, lines: [{ orderLineId: sl, qty: "4" }] })).id);
    const inv = await postInvoice(boss, (await invoiceSalesOrder(boss, so.id)).id);
    expect((await getMove(boss, inv.move_id!)).lines.every((l) => l.tags.some((x) => x.value === "Trading"))).toBe(true);

    // Everything for this goods flow lands in the Trading line: revenue 400, cost of goods 200.
    const by = await profitByTag(boss, { dimensionKey: "business_line", ...range });
    expect(by).toEqual([{ value_id: trading, value: "Trading", income: "400.00", expense: "200.00", profit: "200.00" }]);
  });

  it("existing companies receive the new chart accounts and defaults on upgrade", async () => {
    await withTenant(t, async (tx) => {
      await tx.query("DELETE FROM account_setting WHERE key IN ('lc_margin', 'landed_cost_clearing')");
      await tx.query("UPDATE module_state SET version = '0.2.0' WHERE module = 'accounting'");
    });
    expect((await upgradeModules(t, catalogue)).map((u) => u.module)).toEqual(["accounting"]);
    const keys = await withTenant(t, async (tx) => (await tx.query("SELECT key FROM account_setting WHERE key IN ('lc_margin', 'landed_cost_clearing', 'crew_payable')")).rows.map((r) => r.key));
    expect(keys.sort()).toEqual(["crew_payable", "landed_cost_clearing", "lc_margin"]);
  });
});
