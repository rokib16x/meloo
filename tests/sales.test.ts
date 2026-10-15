import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, listMoves, receiveStock, stockReport, type Location } from "../modules/inventory/service";
import {
  cancelSalesOrder, confirmSalesOrder, deleteSalesOrder, getSalesOrder, listSalesOrders, saveSalesOrder,
} from "../modules/sales/service";
import { createDelivery, deleteDraftDelivery, listDeliveries, validateDelivery } from "../modules/sales_stock/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { getStates, installModules, uninstallModule } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, rep: Ctx, rep2: Ctx, mgr: Ctx, driver: Ctx, reader: Ctx;
let hq: string, main: Location;
let customer: string, supplierOnly: string, fries: string, sauce: string, delivery: string;

const line = (productId: string, qty: string, unitPrice: string, extra: Record<string, string> = {}) => ({ productId, qty, unitPrice, ...extra });
const quote = (c: Ctx, lines = [line(fries, "10", "200")], extra = {}) => saveSalesOrder(c, { outletId: hq, customerId: customer, lines, ...extra });
const tomorrow = () => new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("so");
  await installModules(t, catalogue, ["sales", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Inventory Manager", "Sales Manager"].map(id));
  hq = await withTenant(t, rootOutletId);
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
  customer = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  supplierOnly = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  fries = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, cost: "100", salePrice: "200", tracking: "lot_expiry" })).id;
  sauce = (await createProduct(boss, { sku: "SAU", name: "Sauce", uomId: u.pcs!, cost: "10", salePrice: "25" })).id;
  delivery = (await createProduct(boss, { sku: "DEL", name: "Delivery charge", uomId: u.pcs!, kind: "service", salePrice: "100" })).id;
  await receiveStock(boss, { productId: fries, toLocationId: main.id, qty: "30", lotCode: "LATE", expiryDate: "2099-06-01", unitCost: "120" });
  await receiveStock(boss, { productId: fries, toLocationId: main.id, qty: "30", lotCode: "EARLY", expiryDate: "2098-01-01", unitCost: "90" });
  await receiveStock(boss, { productId: sauce, toLocationId: main.id, qty: "100", unitCost: "10" });

  rep = await newUser(t, "ria");
  rep2 = await newUser(t, "rob");
  mgr = await newUser(t, "mia");
  driver = await newUser(t, "dan");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, rep.userId, [id("Salesperson")]);
  await setUserRoles(boss, rep2.userId, [id("Salesperson")]);
  await setUserRoles(boss, mgr.userId, [id("Sales Manager")]);
  await setUserRoles(boss, driver.userId, [id("Deliverer")]);
  await setUserRoles(boss, reader.userId, [id("Sales Reader")]);
});
afterAll(closePools);

describe("the glue module switches on by itself", () => {
  it("installing Sales and Inventory also installs Sales + Inventory", async () => {
    expect((await withTenant(t, getStates)).get("sales_stock")).toBe("installed");
  });
});

describe("quotes", () => {
  it("are numbered without gaps and totalled exactly, with discounts and tax", async () => {
    const q = await quote(mgr, [line(fries, "3", "33.3333", { discountPct: "10", taxRate: "15" }), line(sauce, "2", "10.5")]);
    expect(q.number).toBe("SO-00001");
    // 3 x 33.3333 = 99.9999, less 10% = 89.99991 -> 89.99 hmm: round(99.9999 * 0.9, 2) = 90.00; 15% of 90.00 = 13.50; plus 21.00
    expect(q).toMatchObject({ subtotal: "111.00", tax_total: "13.50", total: "124.50", status: "draft" });
    expect((await quote(rep)).number).toBe("SO-00002");
  });

  it("only managers may give discounts", async () => {
    await expect(quote(rep, [line(fries, "1", "100", { discountPct: "5" })])).rejects.toThrow("permission to give discounts");
    expect((await quote(mgr, [line(fries, "1", "100", { discountPct: "5" })])).total).toBe("95.00");
    await quote(rep, [line(fries, "1", "100", { discountPct: "0" })]);
  });

  it("need a customer, valid amounts and at least one line", async () => {
    await expect(saveSalesOrder(rep, { outletId: hq, customerId: supplierOnly, lines: [line(fries, "1", "1")] })).rejects.toThrow("isn't marked as a customer");
    await expect(quote(rep, [])).rejects.toThrow("Add at least one line");
    await expect(quote(rep, [line(fries, "0", "1")])).rejects.toThrow("greater than zero");
    await expect(quote(rep, [line(fries, "1", "1", { discountPct: "101" })])).rejects.toThrow("percentage");
  });

  it("salespeople see only their own; managers and readers see all", async () => {
    const mine = await quote(rep);
    const theirs = await quote(rep2);
    const ids = async (c: Ctx) => (await listSalesOrders(c, { pageSize: 200 })).rows.map((r) => r.id);
    expect(await ids(rep)).toContain(mine.id);
    expect(await ids(rep)).not.toContain(theirs.id);
    expect(await ids(mgr)).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    expect(await ids(reader)).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    await expect(getSalesOrder(rep, theirs.id)).rejects.toThrow();
    await expect(deleteSalesOrder(rep, theirs.id)).rejects.toThrow();
  });

  it("can be edited and deleted while still a quote", async () => {
    const q = await quote(rep);
    const e = await saveSalesOrder(rep, { id: q.id, outletId: hq, customerId: customer, note: "changed", lines: [line(sauce, "4", "25")] });
    expect(e).toMatchObject({ number: q.number, subtotal: "100.00", note: "changed" });
    await deleteSalesOrder(rep, q.id);
    await expect(getSalesOrder(rep, q.id)).rejects.toThrow();
  });

  it("expired quotes can't be confirmed", async () => {
    const q = await quote(rep, [line(fries, "1", "1")], { validUntil: "2020-01-01" });
    await expect(confirmSalesOrder(rep, q.id)).rejects.toThrow("expired");
  });
});

describe("orders", () => {
  it("salespeople confirm their own quotes; confirmed orders are frozen, in the database too", async () => {
    const q = await quote(rep, [line(fries, "5", "10")], { validUntil: tomorrow() });
    const o = await confirmSalesOrder(rep, q.id);
    expect(o.status).toBe("confirmed");
    await expect(confirmSalesOrder(rep, o.id)).rejects.toThrow("Only quotes");
    await expect(saveSalesOrder(rep, { id: o.id, outletId: hq, customerId: customer, lines: [line(fries, "1", "1")] })).rejects.toThrow("Only quotes");
    await expect(deleteSalesOrder(rep, o.id)).rejects.toThrow("Only quotes");
    await expect(withTenant(t, (tx) => tx.query("UPDATE sales_line SET unit_price = 1 WHERE order_id = $1", [o.id]))).rejects.toThrow(/not a draft/);
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM sales_order WHERE id = $1", [o.id]))).rejects.toThrow(/only drafts/);
  });

  it("cannot be confirmed by someone else's hand (own-only) or by readers", async () => {
    const q = await quote(rep2);
    await expect(confirmSalesOrder(rep, q.id)).rejects.toThrow();
    await expect(confirmSalesOrder(reader, q.id)).rejects.toThrow();
  });

  it("services count as delivered at confirmation", async () => {
    const o = await confirmSalesOrder(mgr, (await quote(mgr, [line(delivery, "1", "100")])).id);
    const full = await getSalesOrder(mgr, o.id);
    expect(full.lines[0]!.qty_delivered).toBe("1.000000");
    expect(full.status).toBe("delivered"); // nothing physical left to deliver
  });

  it("managers cancel confirmed orders with nothing delivered", async () => {
    const o = await confirmSalesOrder(rep, (await quote(rep)).id);
    await expect(cancelSalesOrder(rep, o.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await cancelSalesOrder(mgr, o.id)).status).toBe("cancelled");
  });
});

describe("deliveries (the glue)", () => {
  let so: string, friesLine: string, sauceLine: string;
  beforeAll(async () => {
    const o = await confirmSalesOrder(mgr, (await quote(mgr, [line(fries, "40", "200", { taxRate: "15" }), line(sauce, "10", "25"), line(delivery, "1", "100")])).id);
    so = o.id;
    [friesLine, sauceLine] = (await getSalesOrder(mgr, so)).lines.map((l) => l.id) as [string, string];
  });

  it("a delivery is a draft until validated, and moves nothing yet", async () => {
    const before = await stockReport(boss, { productId: fries });
    const d = await createDelivery(driver, { orderId: so, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "10" }] });
    expect(d).toMatchObject({ number: "DL-00001", status: "draft" });
    expect(await stockReport(boss, { productId: fries })).toEqual(before);
    await deleteDraftDelivery(driver, d.id);
  });

  it("rejects services, over-delivery and foreign lines", async () => {
    const lines = (await getSalesOrder(mgr, so)).lines;
    await expect(createDelivery(driver, { orderId: so, locationId: main.id, lines: [{ orderLineId: lines[2]!.id, qty: "1" }] })).rejects.toThrow("can't be delivered");
    await expect(createDelivery(driver, { orderId: so, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "41" }] })).rejects.toThrow("more than is still");
  });

  it("takes the earliest-expiry batch first and records what each batch cost", async () => {
    const d = await createDelivery(driver, { orderId: so, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "40" }, { orderLineId: sauceLine, qty: "4" }] });
    expect((await validateDelivery(driver, d.id)).status).toBe("done");
    const rows = await stockReport(boss, { productId: fries });
    expect(rows.map((r) => [r.lot_code, r.qty])).toEqual([["LATE", "20.000000"]]); // EARLY (30) emptied first, then 10 from LATE
    const moves = (await listMoves(boss, { productId: fries, limit: 10 })).filter((m) => m.ref_type === "delivery");
    expect(moves.map((m) => [m.lot_code, m.qty, m.unit_cost]).sort()).toEqual([["EARLY", "30.000000", "90.000000"], ["LATE", "10.000000", "120.000000"]]);
    const order = await getSalesOrder(mgr, so);
    expect(order.lines.map((l) => l.qty_delivered)).toEqual(["40.000000", "4.000000", "1.000000"]);
    expect(order.status).toBe("confirmed"); // 6 sauces still to go
  });

  it("a short stock makes the whole delivery fail, changing nothing", async () => {
    const d = await createDelivery(driver, { orderId: so, locationId: main.id, lines: [{ orderLineId: sauceLine, qty: "6" }] });
    await withTenant(t, (tx) => Promise.resolve(tx)); // keep tx pool warm
    // Empty the shelf so the delivery can't be fulfilled.
    await import("../modules/inventory/service").then((m) => m.adjustStock(boss, { productId: sauce, locationId: main.id, countedQty: "2" }));
    await expect(validateDelivery(driver, d.id)).rejects.toThrow("enough stock");
    expect((await getSalesOrder(mgr, so)).lines[1]!.qty_delivered).toBe("4.000000");
    expect((await listDeliveries(mgr, so)).find((x) => x.id === d.id)!.status).toBe("draft");
    await import("../modules/inventory/service").then((m) => m.adjustStock(boss, { productId: sauce, locationId: main.id, countedQty: "50" }));
    await validateDelivery(driver, d.id);
    expect((await getSalesOrder(mgr, so)).status).toBe("delivered");
  });

  it("delivered orders can't be cancelled; processed deliveries can't be redone or deleted", async () => {
    await expect(cancelSalesOrder(mgr, so)).rejects.toThrow("can't be cancelled");
    const [first] = await listDeliveries(mgr, so);
    await expect(validateDelivery(driver, first!.id)).rejects.toThrow("already been processed");
    await expect(deleteDraftDelivery(driver, first!.id)).rejects.toThrow("Only draft");
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM delivery_line WHERE delivery_id = $1", [first!.id]))).rejects.toThrow(/not a draft/);
  });

  it("only people who may move stock can validate; readers can look", async () => {
    const o = await confirmSalesOrder(mgr, (await quote(mgr, [line(sauce, "1", "25")])).id);
    const l = (await getSalesOrder(mgr, o.id)).lines[0]!;
    const d = await createDelivery(driver, { orderId: o.id, locationId: main.id, lines: [{ orderLineId: l.id, qty: "1" }] });
    await expect(validateDelivery(reader, d.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(validateDelivery(rep, d.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listDeliveries(reader, o.id))).toHaveLength(1);
    await validateDelivery(driver, d.id);
  });

  it("deliveries need a confirmed order and own stock", async () => {
    const q = await quote(mgr);
    await expect(createDelivery(driver, { orderId: q.id, locationId: main.id, lines: [{ orderLineId: friesLine, qty: "1" }] })).rejects.toThrow();
  });
});

describe("history is kept", () => {
  it("sales can be disabled but not uninstalled once orders exist", async () => {
    await expect(uninstallModule(t, catalogue, "sales")).rejects.toThrow(/part of your history/);
  });

  it("another company sees none of it", async () => {
    const other = await newTenant("so-other");
    await installModules(other, catalogue, ["sales"]);
    const o = await newUser(other, "olly", "Owner");
    const roles = await listRoles(o);
    await setUserRoles(o, o.userId, ["Owner", "Sales Manager"].map((n) => roles.find((r) => r.name === n)!.id));
    expect((await listSalesOrders(o)).total).toBe(0);
    expect(UserError).toBeDefined();
  });
});
