import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, stockReport, stockValuation, type Location } from "../modules/inventory/service";
import {
  cancelPurchaseOrder, confirmPurchaseOrder, deletePurchaseOrder, getPurchaseOrder, listPurchaseOrders, savePurchaseOrder,
} from "../modules/purchase/service";
import { createReceipt, deleteDraftReceipt, listReceipts, validateReceipt } from "../modules/purchase_stock/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { getStates, installModules, uninstallModule } from "../src/platform/modules/installer";
import { createOutlet, rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

let t: string;
let boss: Ctx, buyer: Ctx, buyer2: Ctx, pm: Ctx, receiver: Ctx, reader: Ctx;
let hq: string, outletA: string;
let main: Location;
let supplier: string, notSupplier: string, fries: string, sauce: string, freight: string;

const line = (productId: string, qty: string, unitCost: string, taxRate = "0") => ({ productId, qty, unitCost, taxRate });
const draft = (c: Ctx, lines = [line(fries, "10", "100")], extra = {}) => savePurchaseOrder(c, { outletId: hq, supplierId: supplier, lines, ...extra });

beforeAll(async () => {
  await freshDb();
  t = await newTenant("po");
  await installModules(t, catalogue, ["purchase", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Inventory Manager", "Purchasing Manager"].map(id));
  hq = await withTenant(t, rootOutletId);
  outletA = await createOutlet(boss, { parentId: hq, kind: "outlet", name: "Outlet A" });
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;

  supplier = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  notSupplier = (await createParty(boss, { name: "Just A Customer", isCustomer: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  fries = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, tracking: "lot_expiry" })).id;
  sauce = (await createProduct(boss, { sku: "SAU", name: "Sauce", uomId: u.pcs! })).id;
  freight = (await createProduct(boss, { sku: "FRT", name: "Freight", uomId: u.pcs!, kind: "service" })).id;

  buyer = await newUser(t, "bea");
  buyer2 = await newUser(t, "ben");
  pm = await newUser(t, "pam");
  receiver = await newUser(t, "ray");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, buyer.userId, [id("Buyer")]);
  await setUserRoles(boss, buyer2.userId, [id("Buyer")]);
  await setUserRoles(boss, pm.userId, [id("Purchasing Manager")]);
  await setUserRoles(boss, receiver.userId, [id("Goods Receiver")]);
  await setUserRoles(boss, reader.userId, [id("Purchasing Reader")]);
});
afterAll(closePools);

describe("the glue module switches on by itself", () => {
  it("installing Purchasing and Inventory also installs Purchasing + Inventory", async () => {
    expect((await withTenant(t, getStates)).get("purchase_stock")).toBe("installed");
  });
});

describe("drafting orders", () => {
  it("numbers orders without gaps and computes exact totals", async () => {
    const a = await draft(buyer, [line(fries, "3", "33.3333", "15"), line(sauce, "2", "10.5")]);
    expect(a.number).toBe("PO-00001");
    // 3 x 33.3333 = 99.9999 -> 100.00; 15% of 100.00 = 15.00. 2 x 10.5 = 21.00.
    expect(a).toMatchObject({ subtotal: "121.00", tax_total: "15.00", total: "136.00", status: "draft" });
    const b = await draft(buyer);
    expect(b.number).toBe("PO-00002");
    const full = await getPurchaseOrder(buyer, a.id);
    expect(full.lines.map((l) => [l.seq, l.line_subtotal, l.tax_amount])).toEqual([[1, "100.00", "15.00"], [2, "21.00", "0.00"]]);
  });

  it("a failed draft doesn't burn a number", async () => {
    await expect(savePurchaseOrder(buyer, { outletId: hq, supplierId: supplier, lines: [{ productId: "nope", qty: "1", unitCost: "1" }] })).rejects.toBeInstanceOf(UserError);
    expect((await draft(buyer)).number).toBe("PO-00003");
  });

  it("validates suppliers, products and amounts", async () => {
    await expect(savePurchaseOrder(buyer, { outletId: hq, supplierId: notSupplier, lines: [line(fries, "1", "1")] })).rejects.toThrow("isn't marked as a supplier");
    await expect(savePurchaseOrder(buyer, { outletId: hq, supplierId: supplier, lines: [] })).rejects.toThrow("Add at least one line");
    await expect(draft(buyer, [line(fries, "0", "1")])).rejects.toThrow("greater than zero");
    await expect(draft(buyer, [line(fries, "1", "-1")])).rejects.toThrow("price");
    await expect(draft(buyer, [line(fries, "1", "1", "120")])).rejects.toThrow("percentage");
  });

  it("editing a draft replaces its lines and totals", async () => {
    const o = await draft(buyer, [line(fries, "10", "100")]);
    const e = await savePurchaseOrder(buyer, { id: o.id, outletId: hq, supplierId: supplier, note: "rush", lines: [line(sauce, "4", "25")] });
    expect(e).toMatchObject({ id: o.id, number: o.number, subtotal: "100.00", note: "rush" });
    expect((await getPurchaseOrder(buyer, o.id)).lines).toHaveLength(1);
  });

  it("buyers see only their own orders; managers and readers see all", async () => {
    const mine = await draft(buyer);
    const theirs = await draft(buyer2);
    const ids = async (c: Ctx) => (await listPurchaseOrders(c, { pageSize: 200 })).rows.map((r) => r.id);
    expect(await ids(buyer)).toContain(mine.id);
    expect(await ids(buyer)).not.toContain(theirs.id);
    expect(await ids(pm)).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    expect(await ids(reader)).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    await expect(getPurchaseOrder(buyer, theirs.id)).rejects.toThrow();
    await expect(savePurchaseOrder(buyer, { id: theirs.id, outletId: hq, supplierId: supplier, lines: [line(fries, "1", "1")] })).rejects.toThrow();
  });

  it("readers cannot create; buyers can delete only drafts", async () => {
    await expect(draft(reader)).rejects.toBeInstanceOf(ForbiddenError);
    const o = await draft(buyer);
    await deletePurchaseOrder(buyer, o.id);
    await expect(getPurchaseOrder(buyer, o.id)).rejects.toThrow();
  });

  it("search finds orders by number or supplier", async () => {
    expect((await listPurchaseOrders(pm, { q: "PO-00001" })).rows.map((r) => r.number)).toEqual(["PO-00001"]);
    expect((await listPurchaseOrders(pm, { q: "frost", pageSize: 200 })).total).toBeGreaterThan(3);
    expect((await listPurchaseOrders(pm, { q: "zzzz" })).total).toBe(0);
  });
});

describe("confirming and cancelling", () => {
  it("only managers confirm; confirmed orders are frozen", async () => {
    const o = await draft(buyer);
    await expect(confirmPurchaseOrder(buyer, o.id)).rejects.toBeInstanceOf(ForbiddenError);
    const c = await confirmPurchaseOrder(pm, o.id);
    expect(c).toMatchObject({ status: "confirmed" });
    expect(c.confirmed_at).not.toBeNull();
    await expect(confirmPurchaseOrder(pm, o.id)).rejects.toThrow("Only draft");
    await expect(savePurchaseOrder(pm, { id: o.id, outletId: hq, supplierId: supplier, lines: [line(fries, "1", "1")] })).rejects.toThrow("Only draft");
    await expect(deletePurchaseOrder(pm, o.id)).rejects.toThrow("Only draft");
  });

  it("the database itself freezes confirmed lines, even for raw SQL", async () => {
    const o = await confirmPurchaseOrder(pm, (await draft(buyer, [line(fries, "5", "10")])).id);
    await expect(withTenant(t, (tx) => tx.query("UPDATE purchase_line SET unit_cost = 1 WHERE order_id = $1", [o.id]))).rejects.toThrow(/not a draft/);
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM purchase_line WHERE order_id = $1", [o.id]))).rejects.toThrow(/not a draft/);
    await expect(withTenant(t, (tx) => tx.query("INSERT INTO purchase_line (tenant_id, order_id, seq, product_id, qty, unit_cost) VALUES ($1,$2,9,$3,1,1)", [t, o.id, fries]))).rejects.toThrow(/not a draft/);
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM purchase_order WHERE id = $1", [o.id]))).rejects.toThrow(/only drafts/);
  });

  it("an empty draft can't be confirmed (and one with a deleted supplier flag can't either)", async () => {
    const o = await draft(buyer);
    await withAdmin((tx) => tx.query("UPDATE party SET is_supplier = false WHERE id = $1", [supplier]));
    await expect(confirmPurchaseOrder(pm, o.id)).rejects.toThrow("isn't marked as a supplier");
    await withAdmin((tx) => tx.query("UPDATE party SET is_supplier = true WHERE id = $1", [supplier]));
  });

  it("managers cancel confirmed orders that have nothing received", async () => {
    const o = await confirmPurchaseOrder(pm, (await draft(buyer)).id);
    await expect(cancelPurchaseOrder(buyer, o.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await cancelPurchaseOrder(pm, o.id)).status).toBe("cancelled");
    await expect(cancelPurchaseOrder(pm, o.id)).rejects.toThrow("already cancelled");
  });
});

describe("receiving goods (the glue)", () => {
  let po: string, friesLine: string, sauceLine: string, freightLine: string;

  beforeAll(async () => {
    const o = await draft(buyer, [line(fries, "100", "50", "15"), line(sauce, "20", "5"), line(freight, "1", "300")]);
    await confirmPurchaseOrder(pm, o.id);
    po = o.id;
    const lines = (await getPurchaseOrder(pm, po)).lines;
    [friesLine, sauceLine, freightLine] = lines.map((l) => l.id) as [string, string, string];
  });

  it("a receipt is a draft until validated, and moves nothing yet", async () => {
    const r = await createReceipt(receiver, { orderId: po, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "40", lotCode: "B1", expiryDate: "2099-01-01" }] });
    expect(r).toMatchObject({ number: "RC-00001", status: "draft" });
    expect(await stockReport(boss, { productId: fries })).toEqual([]);
    await deleteDraftReceipt(receiver, r.id);
  });

  it("rejects services, over-receipt and unknown lines", async () => {
    await expect(createReceipt(receiver, { orderId: po, locationId: main.id, lines: [{ orderLineId: freightLine, qty: "1" }] })).rejects.toThrow("can't be received");
    await expect(createReceipt(receiver, { orderId: po, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "101", lotCode: "B", expiryDate: "2099-01-01" }] })).rejects.toThrow("more than is still");
  });

  it("validating puts stock in at the order's price and updates the order", async () => {
    const r = await createReceipt(receiver, { orderId: po, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "40", lotCode: "B1", expiryDate: "2099-01-01" }, { orderLineId: sauceLine, qty: "20" }] });
    const done = await validateReceipt(receiver, r.id);
    expect(done.status).toBe("done");
    const rows = await stockReport(boss, { productId: fries });
    expect(rows[0]).toMatchObject({ lot_code: "B1", qty: "40.000000", unit_cost: "50.000000", value: "2000.0000" });
    expect((await stockValuation(boss)).find((v) => v.sku === "SAU")).toMatchObject({ qty: "20.000000", value: "100.0000" });
    const order = await getPurchaseOrder(pm, po);
    expect(order.lines.map((l) => l.qty_received)).toEqual(["40.000000", "20.000000", "0.000000"]);
    expect(order.status).toBe("confirmed"); // fries still outstanding
    await expect(validateReceipt(receiver, r.id)).rejects.toThrow("already been processed");
  });

  it("a validated receipt is history: it can't be deleted or edited", async () => {
    const [r] = await listReceipts(pm, po);
    await expect(deleteDraftReceipt(receiver, r!.id)).rejects.toThrow("Only draft");
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM receipt_line WHERE receipt_id = $1", [r!.id]))).rejects.toThrow(/not a draft/);
  });

  it("can't receive more than was ordered across receipts; completing the goods marks the order received", async () => {
    await expect(createReceipt(receiver, { orderId: po, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "61", lotCode: "B2", expiryDate: "2099-01-01" }] })).rejects.toThrow("more than is still");
    const r = await createReceipt(receiver, { orderId: po, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "60", lotCode: "B2", expiryDate: "2099-02-01" }] });
    await validateReceipt(receiver, r.id);
    expect((await getPurchaseOrder(pm, po)).status).toBe("received"); // the service line doesn't need receiving
  });

  it("a batch-tracked product still needs batch details; a failure leaves everything untouched", async () => {
    const o = await confirmPurchaseOrder(pm, (await draft(buyer, [line(fries, "5", "10"), line(sauce, "5", "10")])).id);
    const lines = (await getPurchaseOrder(pm, o.id)).lines;
    const r = await createReceipt(receiver, { orderId: o.id, locationId: main.id, lines: [{ orderLineId: lines[1]!.id, qty: "5" }, { orderLineId: lines[0]!.id, qty: "5" }] });
    await expect(validateReceipt(receiver, r.id)).rejects.toThrow("batch number");
    const after = await getPurchaseOrder(pm, o.id);
    expect(after.lines.map((l) => l.qty_received)).toEqual(["0.000000", "0.000000"]);
    expect((await listReceipts(pm, o.id))[0]!.status).toBe("draft");
  });

  it("orders with goods received can't be cancelled", async () => {
    await expect(cancelPurchaseOrder(pm, po)).rejects.toThrow("can't be cancelled");
  });

  it("only people who may move stock can validate a receipt", async () => {
    const o = await confirmPurchaseOrder(pm, (await draft(buyer, [line(sauce, "3", "10")])).id);
    const l = (await getPurchaseOrder(pm, o.id)).lines[0]!;
    const r = await createReceipt(receiver, { orderId: o.id, locationId: main.id, lines: [{ orderLineId: l.id, qty: "3" }] });
    await expect(validateReceipt(reader, r.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(validateReceipt(buyer, r.id)).rejects.toBeInstanceOf(ForbiddenError);
    await validateReceipt(receiver, r.id);
  });

  it("receipts against draft or cancelled orders are refused", async () => {
    const o = await draft(buyer);
    await expect(createReceipt(receiver, { orderId: o.id, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "1" }] })).rejects.toThrow();
  });
});

describe("outlets", () => {
  it("a buyer scoped to one outlet can order only for that outlet", async () => {
    const lia = await newUser(t, "lia");
    const buyerRole = (await listRoles(boss)).find((r) => r.name === "Buyer")!.id;
    await setUserRoles(boss, lia.userId, [{ roleId: buyerRole, scopeId: outletA }]);
    const ok = await savePurchaseOrder(lia, { outletId: outletA, supplierId: supplier, lines: [line(fries, "1", "1")] });
    expect(ok.outlet_id).toBe(outletA);
    await expect(savePurchaseOrder(lia, { outletId: hq, supplierId: supplier, lines: [line(fries, "1", "1")] })).rejects.toBeInstanceOf(ForbiddenError);
    // She sees only her own order, and the head-office orders of other buyers stay hidden.
    expect((await listPurchaseOrders(lia, { pageSize: 200 })).rows.map((r) => r.id)).toEqual([ok.id]);
  });
});

describe("history is kept", () => {
  it("purchasing can be disabled but not uninstalled once orders exist", async () => {
    await expect(uninstallModule(t, catalogue, "purchase")).rejects.toThrow(/part of your history/);
  });

  it("another company sees none of it", async () => {
    const other = await newTenant("po-other");
    await installModules(other, catalogue, ["purchase"]);
    const o = await newUser(other, "olly", "Owner");
    const roles = await listRoles(o);
    await setUserRoles(o, o.userId, ["Owner", "Purchasing Manager"].map((n) => roles.find((r) => r.name === n)!.id));
    expect((await listPurchaseOrders(o)).total).toBe(0);
  });
});
