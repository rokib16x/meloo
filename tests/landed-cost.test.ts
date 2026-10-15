import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAccounts, listJournals, trialBalance } from "../modules/accounting/service";
import { postInvoice } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock, stockReport, stockValuation } from "../modules/inventory/service";
import {
  billLandedCost, deleteDraftLandedCost, getLandedCost, getLc, listLandedCosts, listLcs, openLc, postLandedCost, saveLandedCost, settleLc,
} from "../modules/landed_cost/service";
import { confirmPurchaseOrder, getPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { createReceipt, validateReceipt } from "../modules/purchase_stock/service";
import { confirmSalesOrder, getSalesOrder, saveSalesOrder } from "../modules/sales/service";
import { createDelivery, validateDelivery } from "../modules/sales_stock/service";
import { stockReconciliation } from "../modules/stock_account/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules, uninstallModule } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, clerk: Ctx, reader: Ctx;
let hq: string, main: { id: string };
let supplier: string, forwarder: string, customer: string, bankJ: string;
const TODAY = new Date().toISOString().slice(0, 10);
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";

async function receivedPo(product: string, qty: string, cost: string, lot?: string) {
  const po = await confirmPurchaseOrder(boss, (await savePurchaseOrder(boss, { outletId: hq, supplierId: supplier, lines: [{ productId: product, qty, unitCost: cost }] })).id);
  const line = (await getPurchaseOrder(boss, po.id)).lines[0]!.id;
  const r = await createReceipt(boss, { orderId: po.id, locationId: main.id, lines: [{ orderLineId: line, qty, lotCode: lot, expiryDate: lot ? "2099-01-01" : undefined }] });
  await validateReceipt(boss, r.id);
  return { po: po.id, receipt: r.id };
}
const cost = (receiptIds: string[], lines: { kind: "duty" | "freight" | "clearing" | "port" | "other"; label: string; amount: string }[], extra: Record<string, unknown> = {}) =>
  saveLandedCost(clerk, { outletId: hq, costDate: TODAY, receiptIds, lines, ...extra });

let fries: string, wings: string, nuts: string;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("lcost");
  await installModules(t, catalogue, ["landed_cost", "sales", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Contacts Manager", "Products Manager", "Inventory Manager", "Purchasing Manager", "Sales Manager", "Billing Manager", "Deliverer", "Goods Receiver", "Import Manager"].map(id));
  clerk = await newUser(t, "cleo");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, clerk.userId, [id("Import Clerk")]);
  await setUserRoles(boss, reader.userId, [id("Imports Reader")]);
  hq = await withTenant(t, rootOutletId);
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
  supplier = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  forwarder = (await createParty(boss, { name: "Swift Clearing", isSupplier: true })).id;
  customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  bankJ = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  fries = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, cost: "50", salePrice: "120", tracking: "lot_expiry" })).id;
  wings = (await createProduct(boss, { sku: "WNG", name: "Wings", uomId: u.kg!, cost: "50", salePrice: "120", tracking: "lot_expiry" })).id;
  nuts = (await createProduct(boss, { sku: "NUT", name: "Nuts", uomId: u.pcs!, cost: "10", salePrice: "20" })).id;
});
afterAll(closePools);

describe("landed costs", () => {
  it("are spread onto stock still held and into cost of goods for what is already sold, and the books still match the stock", async () => {
    const { receipt } = await receivedPo(fries, "100", "50", "F1"); // 100 kg @ 50 = 5000
    // Sell 40 kg first.
    const so = await confirmSalesOrder(boss, (await saveSalesOrder(boss, { outletId: hq, customerId: customer, lines: [{ productId: fries, qty: "40", unitPrice: "120" }] })).id);
    const sl = (await getSalesOrder(boss, so.id)).lines[0]!.id;
    await validateDelivery(boss, (await createDelivery(boss, { orderId: so.id, locationId: main.id, lines: [{ orderLineId: sl, qty: "40" }] })).id);
    expect(await stockReconciliation(boss)).toMatchObject({ difference: "0.00", ledger: "3000.00" });

    const draft = await cost([receipt], [{ kind: "duty", label: "Customs duty", amount: "800" }, { kind: "freight", label: "Sea freight", amount: "200" }]);
    expect(draft).toMatchObject({ status: "draft", total: "1000.00", number: null });
    const posted = await postLandedCost(boss, draft.id);
    expect(posted).toMatchObject({ status: "posted", number: "LCS-00001" });
    expect(posted.targets).toEqual([expect.objectContaining({ allocated: "1000.00", to_stock: "600.00", to_cogs: "400.00" })]);

    // 60 kg remain: their batch cost rises from 50 to 60, the stock value by 600, cost of goods by 400.
    expect((await stockReport(boss, { productId: fries }))[0]).toMatchObject({ qty: "60.000000", unit_cost: "60.000000", value: "3600.0000" });
    expect(await bal("2060")).toBe("-1000.00"); // landed costs clearing, credit
    expect(await bal("1200")).toBe("3600.00");
    expect(await stockReconciliation(boss)).toMatchObject({ ledger: "3600.00", subledger: "3600.00", difference: "0.00" });
    expect((await stockValuation(boss)).find((v) => v.sku === "FRY")).toMatchObject({ qty: "60.000000", value: "3600.0000" });
  });

  it("the next sale is costed at the new batch cost", async () => {
    const so = await confirmSalesOrder(boss, (await saveSalesOrder(boss, { outletId: hq, customerId: customer, lines: [{ productId: fries, qty: "10", unitPrice: "120" }] })).id);
    const sl = (await getSalesOrder(boss, so.id)).lines[0]!.id;
    const cogs = Number(await bal("5000"));
    await validateDelivery(boss, (await createDelivery(boss, { orderId: so.id, locationId: main.id, lines: [{ orderLineId: sl, qty: "10" }] })).id);
    expect(Number(await bal("5000")) - cogs).toBe(600); // 10 kg at 60
    expect(await stockReconciliation(boss)).toMatchObject({ difference: "0.00" });
  });

  it("the supplier's bill clears 'landed costs clearing'", async () => {
    const c = (await listLandedCosts(boss))[0]!;
    const bill = await billLandedCost(boss, c.id, { supplierId: forwarder, supplierRef: "SW-12" });
    expect(bill).toMatchObject({ kind: "in_bill", total: "1000.00", ref: "SW-12" });
    await postInvoice(boss, bill.id);
    expect(await bal("2060")).toBe("0.00");
    expect(await bal("2000")).toBe("-1000.00"); // owed to the forwarder; nothing else is owed yet
  });

  it("are split to the cent, whatever the number of goods", async () => {
    const a = await receivedPo(wings, "30", "50", "W1");
    const b = await receivedPo(nuts, "30", "50");
    const posted = await postLandedCost(boss, (await cost([a.receipt, b.receipt], [{ kind: "port", label: "Port handling", amount: "100.01" }])).id);
    expect(posted.targets.map((x) => x.allocated).sort()).toEqual(["50.00", "50.01"]);
    expect(posted.targets.reduce((n, x) => n + Number(x.allocated), 0).toFixed(2)).toBe("100.01");
    expect(await stockReconciliation(boss)).toMatchObject({ difference: "0.00" });
  });

  it("can be spread by quantity instead of value", async () => {
    const a = await receivedPo(wings, "10", "100", "W2"); // dear
    const b = await receivedPo(nuts, "30", "1"); // cheap, more units
    const posted = await postLandedCost(boss, (await cost([a.receipt, b.receipt], [{ kind: "freight", label: "Freight", amount: "400" }], { method: "qty" })).id);
    expect(posted.targets.map((x) => [x.product_name, x.allocated]).sort()).toEqual([["Nuts", "300.00"], ["Wings", "100.00"]]);
  });

  it("refuses goods with no value to spread by value, unvalidated receipts, empty cost lists and foreign receipts", async () => {
    await expect(cost([], [{ kind: "duty", label: "x", amount: "1" }])).rejects.toThrow("Choose the receipts");
    const r = await receivedPo(nuts, "5", "1");
    await expect(cost([r.receipt], [])).rejects.toThrow("at least one cost");
    await expect(cost([r.receipt], [{ kind: "duty", label: "x", amount: "0" }])).rejects.toThrow("greater than zero");
    const free = await receivedPo(nuts, "5", "0");
    await expect(postLandedCost(boss, (await cost([free.receipt], [{ kind: "duty", label: "x", amount: "10" }])).id)).rejects.toThrow("by quantity");
    // a draft receipt can't be used
    const po = await confirmPurchaseOrder(boss, (await savePurchaseOrder(boss, { outletId: hq, supplierId: supplier, lines: [{ productId: nuts, qty: "5", unitCost: "1" }] })).id);
    const dl = (await getPurchaseOrder(boss, po.id)).lines[0]!.id;
    const draft = await createReceipt(boss, { orderId: po.id, locationId: main.id, lines: [{ orderLineId: dl, qty: "5" }] });
    await expect(cost([draft.id], [{ kind: "duty", label: "x", amount: "1" }])).rejects.toThrow("validated receipts");
    const other = await newTenant("lcost-o");
    await installModules(other, catalogue, ["landed_cost"]);
    const o = await newUser(other, "olly", "Owner");
    const or = await listRoles(o);
    await setUserRoles(o, o.userId, ["Owner", "Import Manager"].map((n) => or.find((x) => x.name === n)!.id));
    await expect(saveLandedCost(o, { outletId: await withTenant(other, rootOutletId), costDate: TODAY, receiptIds: [r.receipt], lines: [{ kind: "duty", label: "x", amount: "1" }] })).rejects.toThrow("doesn't exist");
  });

  it("only managers post; drafts can be edited and deleted; posted ones are frozen", async () => {
    const r = await receivedPo(nuts, "10", "2");
    const d = await cost([r.receipt], [{ kind: "duty", label: "Duty", amount: "20" }]);
    await expect(postLandedCost(clerk, d.id)).rejects.toBeInstanceOf(ForbiddenError);
    const edited = await saveLandedCost(clerk, { id: d.id, outletId: hq, costDate: TODAY, receiptIds: [r.receipt], lines: [{ kind: "duty", label: "Duty", amount: "30" }] });
    expect(edited.total).toBe("30.00");
    await deleteDraftLandedCost(clerk, d.id);
    const p = await postLandedCost(boss, (await cost([r.receipt], [{ kind: "duty", label: "Duty", amount: "20" }])).id);
    await expect(deleteDraftLandedCost(clerk, p.id)).rejects.toThrow("can't be deleted");
    await expect(saveLandedCost(clerk, { id: p.id, outletId: hq, costDate: TODAY, receiptIds: [r.receipt], lines: [{ kind: "duty", label: "x", amount: "1" }] })).rejects.toThrow("can't be changed");
    await expect(withTenant(t, (tx) => tx.query("UPDATE landed_cost_line SET amount = 1 WHERE landed_cost_id = $1", [p.id]))).rejects.toThrow(/not a draft/);
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM landed_cost_target WHERE landed_cost_id = $1", [p.id]))).rejects.toThrow(/not a draft/);
    await expect(postLandedCost(boss, p.id)).rejects.toThrow("already posted");
    expect((await getLandedCost(reader, p.id)).status).toBe("posted");
  });

  it("revaluing stock is refused for another company, even by direct call", async () => {
    await expect(withTenant(t, (tx) => tx.query("SELECT stock_revalue($1, $2, NULL, 1, 'x', NULL, NULL, $3)", ["00000000-0000-4000-8000-000000000000", nuts, boss.userId]))).rejects.toThrow(/wrong company/);
    await expect(withTenant(t, (tx) => tx.query("UPDATE stock_value SET value = 0"))).rejects.toThrow(/permission denied/);
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM stock_revaluation"))).rejects.toThrow(/permission denied/);
  });
});

describe("letters of credit", () => {
  let po: string;
  beforeAll(async () => {
    po = (await receivedPo(fries, "20", "50", "F9")).po;
  });

  let clearing0 = 0;
  it("opening an LC books the margin deposit and the bank charges", async () => {
    clearing0 = Number(await bal("2060")); // earlier landed costs that suppliers have not billed yet
    const lc = await openLc(clerk, { outletId: hq, lcNo: "LC-2610-01", purchaseOrderId: po, bankName: "City Bank", openedOn: TODAY, lcAmount: "10000", marginAmount: "2000", chargesAmount: "150", journalId: bankJ });
    expect(lc).toMatchObject({ lc_no: "LC-2610-01", status: "open", margin_amount: "2000.00", charges_amount: "150.00" });
    expect(await bal("1160")).toBe("2000.00");
    expect(Number(await bal("2060")) - clearing0).toBe(150); // charges wait in clearing (debit) until spread onto goods
    await expect(openLc(clerk, { outletId: hq, lcNo: "LC-2610-01", purchaseOrderId: po, bankName: "x", openedOn: TODAY, lcAmount: "1", journalId: bankJ })).rejects.toThrow("already exists");
    await expect(openLc(clerk, { outletId: hq, lcNo: "X", purchaseOrderId: po, bankName: "x", openedOn: TODAY, lcAmount: "100", marginAmount: "200", journalId: bankJ })).rejects.toThrow("margin can't be more");
    await expect(openLc(reader, { outletId: hq, lcNo: "Y", purchaseOrderId: po, bankName: "x", openedOn: TODAY, lcAmount: "1", journalId: bankJ })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("LC charges can be spread onto the goods once, and only once", async () => {
    const lc = (await listLcs(clerk))[0]!;
    const receipts = await withTenant(t, async (tx) => (await tx.query("SELECT id FROM receipt WHERE order_id = $1", [po])).rows.map((r) => r.id as string));
    const c = await postLandedCost(boss, (await cost(receipts, [], { lcId: lc.id, includeLcCharges: true })).id);
    expect(c.total).toBe("150.00");
    expect(Number(await bal("2060")) - clearing0).toBe(0); // cleared: Dr 150 at opening, Cr 150 now
    await expect(cost(receipts, [], { lcId: lc.id, includeLcCharges: true })).rejects.toThrow("already included");
    expect(await stockReconciliation(boss)).toMatchObject({ difference: "0.00" });
  });

  it("settling applies the margin to what we owe the supplier; opened LCs can't be altered", async () => {
    const lc = (await listLcs(clerk))[0]!;
    await expect(settleLc(clerk, lc.id)).rejects.toBeInstanceOf(ForbiddenError);
    const payableBefore = Number(await bal("2000"));
    const done = await settleLc(boss, lc.id);
    expect(done.status).toBe("settled");
    expect(await bal("1160")).toBe("0.00");
    expect(payableBefore - Number(await bal("2000"))).toBe(-2000); // the debit reduced what we owe (balance rose by 2000)
    await expect(settleLc(boss, lc.id)).rejects.toThrow("already settled");
    await expect(withTenant(t, (tx) => tx.query("UPDATE lc SET margin_amount = 1 WHERE id = $1", [lc.id]))).rejects.toThrow(/cannot be changed/);
    expect((await getLc(reader, lc.id)).status).toBe("settled");
  });
});

describe("history is kept", () => {
  it("imports can be disabled but not uninstalled once records exist; accounting keeps its own entries", async () => {
    await expect(uninstallModule(t, catalogue, "landed_cost")).rejects.toThrow(/part of your history/);
    expect((await listAccounts(boss)).length).toBeGreaterThan(30);
  });
});
