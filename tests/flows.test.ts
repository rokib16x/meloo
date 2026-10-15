import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAccounts, listJournals, profitAndLoss, setLockDate, trialBalance, listMoves, getMove } from "../modules/accounting/service";
import { cancelInvoice, getInvoice, postInvoice, registerPayment, vatReport } from "../modules/billing/service";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { adjustStock, createLocation, issueStock, listLocations, receiveStock, reverseMove, stockReport, type Location } from "../modules/inventory/service";
import { billPurchaseOrder } from "../modules/purchase_billing/service";
import { confirmPurchaseOrder, getPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { createReceipt, validateReceipt } from "../modules/purchase_stock/service";
import { invoiceSalesOrder } from "../modules/sales_billing/service";
import { confirmSalesOrder, getSalesOrder, saveSalesOrder } from "../modules/sales/service";
import { createDelivery, validateDelivery } from "../modules/sales_stock/service";
import { stockReconciliation } from "../modules/stock_account/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { getStates, installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, storekeeper: Ctx;
let hq: string, main: Location, kfcRoom: Location;
let customer: string, supplier: string, kfc: string, fries: string, wings: string, delivery: string;
const TODAY = new Date().toISOString().slice(0, 10);

async function roles(tenant: string, owner: Ctx) {
  const all = await listRoles(owner);
  return (...names: string[]) => names.map((n) => all.find((r) => r.name === n)!.id);
}
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";
const moves = async (source: string) => (await listMoves(boss, { pageSize: 200 })).rows.filter((m) => m.source_type === source);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("flow");
  await installModules(t, catalogue, ["purchase", "sales", "inventory", "billing"]);
  boss = await newUser(t, "boss", "Owner");
  const pick = await roles(t, boss);
  await setUserRoles(boss, boss.userId, pick("Owner", "Chief Accountant", "Contacts Manager", "Products Manager", "Inventory Manager", "Purchasing Manager", "Sales Manager", "Billing Manager", "Deliverer", "Goods Receiver"));
  storekeeper = await newUser(t, "stan");
  await setUserRoles(boss, storekeeper.userId, pick("Storekeeper"));
  hq = await withTenant(t, rootOutletId);
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
  customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  supplier = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  kfc = (await createParty(boss, { name: "KFC", isCustomer: true })).id;
  kfcRoom = await createLocation(boss, { outletId: hq, name: "KFC room", ownerPartyId: kfc });
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  fries = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, cost: "50", salePrice: "120", tracking: "lot_expiry" })).id;
  wings = (await createProduct(boss, { sku: "WNG", name: "Wings", uomId: u.kg!, cost: "80", salePrice: "150" })).id;
  delivery = (await createProduct(boss, { sku: "DEL", name: "Delivery", uomId: u.pcs!, kind: "service", salePrice: "100" })).id;
});
afterAll(closePools);

describe("the modules connect themselves", () => {
  it("installing the four apps also installs every glue module", async () => {
    const states = await withTenant(t, getStates);
    for (const m of ["accounting", "purchase_stock", "sales_stock", "sales_billing", "purchase_billing", "stock_account"]) expect(states.get(m), m).toBe("installed");
  });
});

describe("buy: purchase order -> receipt -> bill -> payment", () => {
  let po: string, friesLine: string;

  it("receiving goods values them into the ledger and the books agree with the stock records", async () => {
    const o = await confirmPurchaseOrder(boss, (await savePurchaseOrder(boss, { outletId: hq, supplierId: supplier, lines: [{ productId: fries, qty: "100", unitCost: "50", taxRate: "15" }] })).id);
    po = o.id;
    friesLine = (await getPurchaseOrder(boss, po)).lines[0]!.id;
    const r = await createReceipt(boss, { orderId: po, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "60", lotCode: "F1", expiryDate: "2099-01-01" }] });
    await validateReceipt(boss, r.id);
    expect(await bal("1200")).toBe("3000.00"); // stock
    expect(await bal("2050")).toBe("-3000.00"); // goods received not billed (credit)
    expect(await stockReconciliation(boss)).toEqual({ ledger: "3000.00", subledger: "3000.00", difference: "0.00" });
    const entry = (await moves("stock_move"))[0]!;
    expect(entry).toMatchObject({ journal_code: "STK", total: "3000.00" });
  });

  it("billing what arrived clears 'goods received not billed' and adds input VAT and a payable", async () => {
    const draft = await billPurchaseOrder(boss, po, { supplierRef: "FROST-9" });
    expect(draft).toMatchObject({ kind: "in_bill", subtotal: "3000.00", tax_total: "450.00", total: "3450.00", ref: "FROST-9" });
    const posted = await postInvoice(boss, draft.id);
    expect(await bal("2050")).toBe("0.00"); // cleared
    expect(await bal("1300")).toBe("450.00");
    expect(await bal("2000")).toBe("-3450.00");
    expect((await getPurchaseOrder(boss, po)).lines[0]!.qty_billed).toBe("60.000000");
    await expect(billPurchaseOrder(boss, po)).rejects.toThrow("Nothing to bill");
    expect(posted.status).toBe("posted");
  });

  it("the rest arrives, is billed, paid, and the order is done", async () => {
    const r = await createReceipt(boss, { orderId: po, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "40", lotCode: "F2", expiryDate: "2099-06-01" }] });
    await validateReceipt(boss, r.id);
    expect((await getPurchaseOrder(boss, po)).status).toBe("received");
    const bill = await postInvoice(boss, (await billPurchaseOrder(boss, po)).id);
    expect(bill.total).toBe("2300.00");
    expect((await getPurchaseOrder(boss, po)).status).toBe("done");
    const bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
    await registerPayment(boss, { kind: "out", partyId: supplier, amount: "5750", date: TODAY, journalId: bank, outletId: hq, allocations: [{ invoiceId: bill.id, amount: "2300" }] });
    expect(await bal("2000")).toBe("0.00"); // owed 3450 + 2300 = 5750, all paid
  });
});

describe("sell: sales order -> delivery -> invoice -> payment", () => {
  let so: string, friesLine: string;

  it("delivering relieves stock into cost of goods sold at each batch's cost", async () => {
    // stock: 60 @ 50 (F1) and 40 @ 50 (F2). Add a dearer batch to see the batch cost used.
    await receiveStock(boss, { productId: fries, toLocationId: main.id, qty: "20", lotCode: "F0", expiryDate: "2098-01-01", unitCost: "60" });
    const o = await confirmSalesOrder(boss, (await saveSalesOrder(boss, { outletId: hq, customerId: customer, lines: [{ productId: fries, qty: "30", unitPrice: "120", taxRate: "15" }, { productId: delivery, qty: "1", unitPrice: "100" }] })).id);
    so = o.id;
    friesLine = (await getSalesOrder(boss, so)).lines[0]!.id;
    const cogsBefore = Number(await bal("5000"));
    const d = await createDelivery(boss, { orderId: so, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "25" }] });
    await validateDelivery(boss, d.id);
    // FEFO: F0 (20 @ 60 = 1200) first, then 5 from F1 (5 @ 50 = 250)
    expect(Number(await bal("5000")) - cogsBefore).toBe(1450);
    expect(await stockReconciliation(boss)).toMatchObject({ difference: "0.00" });
  });

  it("an invoice bills only what was delivered; posting books revenue and VAT and updates the order", async () => {
    const draft = await invoiceSalesOrder(boss, so);
    expect(draft.subtotal).toBe("3100.00"); // 25 x 120 + delivery service 100
    const posted = await postInvoice(boss, draft.id);
    expect(posted.number).toMatch(/^INV-/);
    const lines = (await getSalesOrder(boss, so)).lines;
    expect(lines.map((l) => l.qty_invoiced)).toEqual(["25.000000", "1.000000"]);
    expect((await getSalesOrder(boss, so)).status).toBe("confirmed"); // 5 kg still to deliver
    await expect(invoiceSalesOrder(boss, so)).rejects.toThrow("Nothing to invoice");
  });

  it("the rest is delivered and invoiced, and the order is done", async () => {
    const d = await createDelivery(boss, { orderId: so, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "5" }] });
    await validateDelivery(boss, d.id);
    const second = await postInvoice(boss, (await invoiceSalesOrder(boss, so)).id);
    expect(second.subtotal).toBe("600.00");
    expect((await getSalesOrder(boss, so)).status).toBe("done");
  });

  it("can't invoice more than was ordered, even with two drafts open", async () => {
    const o = await confirmSalesOrder(boss, (await saveSalesOrder(boss, { outletId: hq, customerId: customer, lines: [{ productId: wings, qty: "4", unitPrice: "150" }] })).id);
    await receiveStock(boss, { productId: wings, toLocationId: main.id, qty: "10", unitCost: "80" });
    const wl = (await getSalesOrder(boss, o.id)).lines[0]!.id;
    await validateDelivery(boss, (await createDelivery(boss, { orderId: o.id, locationId: main.id, lines: [{ orderLineId: wl, qty: "4" }] })).id);
    const a = await invoiceSalesOrder(boss, o.id);
    const b = await invoiceSalesOrder(boss, o.id); // both drafts bill the same 4 kg
    await postInvoice(boss, a.id);
    await expect(postInvoice(boss, b.id)).rejects.toThrow("more than was ordered");
    expect((await getInvoice(boss, b.id)).status).toBe("draft"); // untouched
    expect((await getSalesOrder(boss, o.id)).lines[0]!.qty_invoiced).toBe("4.000000");
  });

  it("cancelling an invoice frees the quantities and reopens the order", async () => {
    const o = await confirmSalesOrder(boss, (await saveSalesOrder(boss, { outletId: hq, customerId: customer, lines: [{ productId: delivery, qty: "2", unitPrice: "100" }] })).id);
    const inv = await postInvoice(boss, (await invoiceSalesOrder(boss, o.id)).id);
    expect((await getSalesOrder(boss, o.id)).status).toBe("done");
    await cancelInvoice(boss, inv.id);
    expect((await getSalesOrder(boss, o.id)).lines[0]!.qty_invoiced).toBe("0.000000");
    expect((await getSalesOrder(boss, o.id)).status).toBe("delivered");
    await postInvoice(boss, (await invoiceSalesOrder(boss, o.id)).id); // can be invoiced again
  });

  it("a customer payment settles the invoice; profit is revenue less cost, and VAT is reported", async () => {
    const open = (await getSalesOrder(boss, so));
    expect(open.status).toBe("done");
    const bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
    const invoices = await withTenant(t, async (tx) => (await tx.query("SELECT id, total::text AS total FROM invoice WHERE source_id = $1 AND status = 'posted' ORDER BY created_at", [so])).rows);
    const paid = await registerPayment(boss, { kind: "in", partyId: customer, amount: "4240", date: TODAY, journalId: bank, outletId: hq, allocations: invoices.map((i) => ({ invoiceId: i.id, amount: i.total })) });
    expect(paid.amount).toBe("4240.00"); // 3550 + 690 incl. 15% VAT
    expect((await getInvoice(boss, invoices[0]!.id)).residual).toBe("0.00");
    const year = new Date().getFullYear();
    const pl = await profitAndLoss(boss, { from: `${year}-01-01`, to: `${year}-12-31` });
    expect(Number(pl.total_income)).toBeGreaterThan(0);
    const vat = await vatReport(boss, { from: TODAY, to: TODAY });
    expect(Number(vat.output_vat)).toBeGreaterThan(0);
    expect(vat.input_vat).toBe("750.00"); // 450 on the first bill + 300 on the second
  });
});

describe("other stock events reach the books", () => {
  it("stock counts book gains and losses to the adjustment account; undoing a delivery returns it to stock", async () => {
    const before = await stockReconciliation(boss);
    expect(before.difference).toBe("0.00");
    const f = (await stockReport(boss, { productId: fries }))[0]!;
    await adjustStock(boss, { productId: fries, locationId: main.id, lotId: f.lot_id!, countedQty: String(Number(f.qty) - 2) });
    expect(Number(await bal("5950"))).toBeGreaterThan(0); // a loss is an expense
    expect(await stockReconciliation(boss)).toMatchObject({ difference: "0.00" });

    const [m] = await issueStock(boss, { productId: wings, fromLocationId: main.id, qty: "1" });
    const cogs = Number(await bal("5000"));
    await reverseMove(boss, m!.id);
    expect(cogs - Number(await bal("5000"))).toBe(80);
    expect(await stockReconciliation(boss)).toMatchObject({ difference: "0.00" });
  });

  it("a client's own goods never touch the company's books", async () => {
    const before = (await moves("stock_move")).length;
    await receiveStock(boss, { productId: fries, toLocationId: kfcRoom.id, qty: "500", lotCode: "KFC1", expiryDate: "2099-01-01" });
    await issueStock(boss, { productId: fries, fromLocationId: kfcRoom.id, qty: "100" });
    expect((await moves("stock_move")).length).toBe(before);
    expect(await stockReconciliation(boss)).toMatchObject({ difference: "0.00" });
  });

  it("transfers between the company's own locations book nothing", async () => {
    const other = await createLocation(boss, { outletId: hq, name: "Second shelf" });
    const before = (await moves("stock_move")).length;
    const { transferStock } = await import("../modules/inventory/service");
    await transferStock(boss, { productId: wings, fromLocationId: main.id, toLocationId: other.id, qty: "2" });
    expect((await moves("stock_move")).length).toBe(before);
  });

  it("everything posted balances, and the trial balance still foots", async () => {
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
    const e = await getMove(boss, (await moves("invoice"))[0]!.id);
    expect(e.total_debit).toBe(e.total_credit);
    expect((await listAccounts(boss)).length).toBeGreaterThan(20);
  });
});

describe("the books and the stock move together", () => {
  it("a closed period stops stock movements instead of leaving the books behind", async () => {
    const t2 = await newTenant("flow-lock");
    await installModules(t2, catalogue, ["purchase", "sales", "inventory", "billing"]);
    const o = await newUser(t2, "olive", "Owner");
    const pick = await roles(t2, o);
    await setUserRoles(o, o.userId, pick("Owner", "Chief Accountant", "Products Manager", "Inventory Manager", "Contacts Manager"));
    const loc = (await listLocations(o)).find((l) => l.name === "Main stock")!;
    const u = Object.fromEntries((await listUnits(o)).units.map((x) => [x.name, x.id]));
    const p = (await createProduct(o, { sku: "X", name: "X", uomId: u.pcs!, cost: "10" })).id;
    await setLockDate(o, TODAY);
    await expect(receiveStock(o, { productId: p, toLocationId: loc.id, qty: "5", unitCost: "10" })).rejects.toThrow("books are closed");
    expect(await stockReport(o, { productId: p })).toEqual([]); // no stock without its accounting entry
    expect(await withTenant(t2, async (tx) => (await tx.query("SELECT count(*)::int AS n FROM stock_move")).rows[0].n)).toBe(0);
  });

  it("without accounting installed, stock works as before", async () => {
    const t3 = await newTenant("flow-nobooks");
    await installModules(t3, catalogue, ["inventory"]);
    expect((await withTenant(t3, getStates)).has("stock_account")).toBe(false);
    const o = await newUser(t3, "ola", "Owner");
    const pick = await roles(t3, o);
    await setUserRoles(o, o.userId, pick("Owner", "Products Manager", "Inventory Manager"));
    const loc = (await listLocations(o)).find((l) => l.name === "Main stock")!;
    const u = Object.fromEntries((await listUnits(o)).units.map((x) => [x.name, x.id]));
    const p = (await createProduct(o, { sku: "Y", name: "Y", uomId: u.pcs!, cost: "10" })).id;
    await receiveStock(o, { productId: p, toLocationId: loc.id, qty: "5", unitCost: "10" });
    expect((await stockReport(o, { productId: p }))[0]!.qty).toBe("5.000000");
  });
});
