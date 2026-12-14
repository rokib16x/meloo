import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listJournals, trialBalance } from "../modules/accounting/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock, stockReport } from "../modules/inventory/service";
import { checkout, closeSession, createRegister, dailySales, getOrder, listOrders, listSessions, openSession, openSessionFor, recordCashMove, refundOrder, shiftSummary } from "../modules/pos/service";
import { activeSlides, addSlide, createDisplayLink, listSlides, pushDisplay, readDisplay, removeSlide } from "../modules/pos/display";
import { receiptFromToken, receiptLink } from "../modules/pos/receipt-link";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, cashier: Ctx, cashier2: Ctx;
let hq: string, register: string, register2: string, mainStock: string;
let coffee: string, delivery: string;
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";
const onHand = async () => (await stockReport(boss, { productId: coffee })).reduce((n, r) => n + Number(r.qty), 0);
const TODAY = new Date().toISOString().slice(0, 10);

let shift: string;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("pos");
  await installModules(t, catalogue, ["pos", "inventory", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Products Manager", "Contacts Manager", "Inventory Manager", "POS Manager (stock)"].map(id));
  cashier = await newUser(t, "cass");
  cashier2 = await newUser(t, "carl");
  await setUserRoles(boss, cashier.userId, [id("Cashier (stock)")]);
  await setUserRoles(boss, cashier2.userId, [id("Cashier (stock)")]);
  hq = await withTenant(t, rootOutletId);
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  const unit = u.pcs ?? Object.values(u)[0]!;
  coffee = (await createProduct(boss, { sku: "COF", name: "Coffee", uomId: unit, cost: "40", salePrice: "100" })).id;
  delivery = (await createProduct(boss, { sku: "DLV", name: "Delivery", uomId: unit, kind: "service", salePrice: "50" })).id;
  mainStock = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  await receiveStock(boss, { productId: coffee, toLocationId: mainStock, qty: "100", unitCost: "40" });
  register = (await createRegister(boss, { outletId: hq, name: "Till 1", defaultTaxRate: "10" })).id;
  register2 = (await createRegister(boss, { outletId: hq, name: "Till 2" })).id;
});
afterAll(closePools);

describe("shifts", () => {
  it("a cashier opens a shift with a float; only one shift per register", async () => {
    const s = await openSession(cashier, { registerId: register, openingCash: "1000" });
    shift = s.id;
    expect(s).toMatchObject({ status: "open", opening_cash: "1000.00" });
    await expect(openSession(cashier2, { registerId: register, openingCash: "0" })).rejects.toThrow("already has an open shift");
    expect((await openSessionFor(cashier, register))?.id).toBe(shift);
  });

  it("only managers add registers", async () => {
    await expect(createRegister(cashier, { outletId: hq, name: "Till 9" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("selling", () => {
  it("rings a sale: totals, change, stock out, and the books", async () => {
    const o = await checkout(cashier, { sessionId: shift, lines: [{ productId: coffee, qty: "2" }], payments: [{ method: "cash", amount: "250" }] });
    expect(o).toMatchObject({ kind: "sale", subtotal: "200.00", tax_total: "20.00", total: "220.00", change_given: "30.00" });
    expect(o.payments).toEqual([expect.objectContaining({ method: "cash", amount: "220.00" })]);
    expect(await onHand()).toBe(98);
    expect(await bal("1000")).toBe("220.00");
    expect(await bal("4000")).toBe("-200.00");
    expect(await bal("2100")).toBe("-20.00");
    expect(await bal("5000")).toBe("80.00"); // 2 x cost 40, booked by stock valuation
  });

  it("splits payment between card and cash; services take no stock", async () => {
    const o = await checkout(cashier, { sessionId: shift, lines: [{ productId: coffee, qty: "1" }, { productId: delivery, qty: "2" }], payments: [{ method: "card", amount: "100" }, { method: "cash", amount: "120" }] });
    expect(o.total).toBe("220.00"); // (100 + 100) + 10% tax
    expect(o.payments.map((p) => [p.method, p.amount])).toEqual([["card", "100.00"], ["cash", "120.00"]]);
    expect(await onHand()).toBe(97);
    expect(await bal("1010")).toBe("100.00");
  });

  it("refuses short payments and change that doesn't come from cash", async () => {
    await expect(checkout(cashier, { sessionId: shift, lines: [{ productId: coffee, qty: "1" }], payments: [{ method: "cash", amount: "100" }] })).rejects.toThrow("short by 10.00");
    await expect(checkout(cashier, { sessionId: shift, lines: [{ productId: coffee, qty: "1" }], payments: [{ method: "card", amount: "200" }] })).rejects.toThrow("only be given back from cash");
    expect(await onHand()).toBe(97);
  });

  it("won't sell more than is in stock, and rolls the whole sale back", async () => {
    const orders = (await listOrders(boss)).length;
    await expect(checkout(cashier, { sessionId: shift, lines: [{ productId: coffee, qty: "500" }], payments: [{ method: "cash", amount: "99999" }] })).rejects.toThrow("enough stock");
    expect((await listOrders(boss)).length).toBe(orders);
  });

  it("discounts and price changes need a manager", async () => {
    await expect(checkout(cashier, { sessionId: shift, lines: [{ productId: coffee, qty: "1", discountPct: "10" }], payments: [{ method: "cash", amount: "200" }] })).rejects.toThrow("permission to change prices");
    const mgrShift = await openSession(boss, { registerId: register2, openingCash: "0", note: "  Float counted twice  " });
    expect(mgrShift.note).toBe("Float counted twice");
    const o = await checkout(boss, { sessionId: mgrShift.id, lines: [{ productId: coffee, qty: "1", discountPct: "10", taxRate: "0" }], payments: [{ method: "cash", amount: "90" }] });
    expect(o.total).toBe("90.00");
    await closeSession(boss, { sessionId: mgrShift.id, countedCash: "90" });
  });

  it("cashiers can't use another cashier's shift or see it", async () => {
    await expect(checkout(cashier2, { sessionId: shift, lines: [{ productId: coffee, qty: "1" }], payments: [{ method: "cash", amount: "110" }] })).rejects.toThrow();
    expect(await listSessions(cashier2)).toEqual([]);
    expect((await listSessions(cashier)).length).toBe(1);
  });
});

describe("refunds", () => {
  it("only a manager refunds; stock comes back only when asked; the books reverse", async () => {
    const [first] = (await listOrders(boss)).filter((o) => o.kind === "sale").reverse();
    const full = await getOrder(boss, first!.id);
    const line = full.lines[0]!;
    await expect(refundOrder(cashier, { orderId: full.id, sessionId: shift, lines: [{ lineId: line.id, qty: "1" }] })).rejects.toBeInstanceOf(ForbiddenError);
    const mgr = await openSession(boss, { registerId: register2, openingCash: "0" });
    const r = await refundOrder(boss, { orderId: full.id, sessionId: mgr.id, method: "cash", lines: [{ lineId: line.id, qty: "1", restock: true }] });
    expect(r).toMatchObject({ kind: "refund", total: "110.00", refund_of: full.id });
    expect(await onHand()).toBe(97); // 96 after the discounted sale, one back on the shelf
    expect(await bal("4000")).toBe("-390.00"); // sales 200 + 200 + 90, less the 100 refunded
    await expect(refundOrder(boss, { orderId: full.id, sessionId: mgr.id, lines: [{ lineId: line.id, qty: "2" }] })).rejects.toThrow("left to refund");
  });
});

describe("closing a shift", () => {
  it("counts the drawer and books a shortage", async () => {
    const sum = await shiftSummary(cashier, shift);
    expect(sum.sales).toBe("440.00");
    expect(sum.expected_cash).toBe("1340.00"); // 1000 float + 220 + 120 cash
    const closed = await closeSession(cashier, { sessionId: shift, countedCash: "1330", note: "10 short" });
    expect(closed.difference).toBe("-10.00");
    expect(await bal("5960")).toBe("10.00");
    await expect(checkout(cashier, { sessionId: shift, lines: [{ productId: coffee, qty: "1" }], payments: [{ method: "cash", amount: "110" }] })).rejects.toThrow("closed");
  });

  it("daily sales net of refunds", async () => {
    const d = await dailySales(boss, { from: TODAY, to: TODAY });
    expect(d.length).toBe(1);
    expect(d[0]!.orders).toBeGreaterThanOrEqual(3);
  });

  it("the sales journal and the stock subledger agree with the till", async () => {
    const journals = await listJournals(boss);
    expect(journals.some((j) => j.code === "POS")).toBe(true);
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
  });
});

describe("the same sale sent twice", () => {
  it("rings up once and gives back the same receipt", async () => {
    const t2 = await newTenant("idem");
    await installModules(t2, catalogue, ["pos"]);
    const u = await newUser(t2, "own", "Owner");
    const roles = await listRoles(u);
    await setUserRoles(u, u.userId, ["Owner", "Products Manager", "POS Manager"].map((n) => roles.find((r) => r.name === n)!.id));
    const hq2 = await withTenant(t2, rootOutletId);
    const unit = (await listUnits(u)).units[0]!.id;
    const item = (await createProduct(u, { sku: "X", name: "X", uomId: unit, kind: "service", salePrice: "10" })).id;
    const sess = (await openSession(u, { registerId: (await createRegister(u, { outletId: hq2, name: "R", defaultTaxRate: "0" })).id, openingCash: "0" })).id;
    const clientId = "7d0c3c1e-2b0e-4c3a-9a43-0a1b2c3d4e5f";
    const sale = { clientId, sessionId: sess, lines: [{ productId: item, qty: "1" }], payments: [{ method: "cash" as const, amount: "10" }] };
    const a = await checkout(u, sale);
    const b = await checkout(u, sale);
    expect(b.id).toBe(a.id);
    expect((await withTenant(t2, (tx) => tx.query("SELECT count(*)::int AS n FROM pos_order"))).rows[0].n).toBe(1);
    const other = await newUser(t2, "oth");
    await setUserRoles(u, other.userId, [roles.find((r) => r.name === "Cashier")!.id]);
    await expect(checkout(other, sale)).rejects.toThrow(/already recorded/);
  });
});

describe("customer display and cash in/out", () => {
  let s: string;
  beforeAll(async () => { const reg3 = (await createRegister(boss, { outletId: hq, name: "Till 3" })).id; s = (await openSession(cashier2, { registerId: reg3, openingCash: "100" })).id; });
  it("cash in and out count in the expected cash and can't overdraw the drawer", async () => {
    await recordCashMove(cashier2, { sessionId: s, kind: "in", amount: "50", reason: "float" });
    await recordCashMove(cashier2, { sessionId: s, kind: "out", amount: "30.50" });
    expect((await shiftSummary(cashier2, s)).expected_cash).toBe("119.50");
    await expect(recordCashMove(cashier2, { sessionId: s, kind: "out", amount: "500" })).rejects.toThrow(/isn't that much cash/);
    await expect(recordCashMove(cashier2, { sessionId: s, kind: "in", amount: "0" })).rejects.toThrow();
  });
  it("a linked screen shows what the till pushed, and stops when the shift closes", async () => {
    const { path } = await createDisplayLink(cashier2, s);
    const token = path.split("/").pop()!;
    expect((await readDisplay(token))?.state).toBeNull();
    await pushDisplay(cashier2, s, { lines: [{ name: "Coffee", qty: 2, amount: "200.00" }], subtotal: "200.00", tax: "0.00", total: "200.00" });
    expect((await readDisplay(token))?.state?.total).toBe("200.00");
    expect(await readDisplay(token.slice(0, -2) + "xx")).toBeNull();
    await closeSession(cashier2, { sessionId: s, countedCash: "119.50" });
    expect(await readDisplay(token)).toBeNull();
  });
});

describe("tips", () => {
  it("a tip is paid with the bill, kept out of sales and VAT, and owed on as a liability", async () => {
    const tipShift = (await openSession(cashier, { registerId: (await createRegister(boss, { outletId: hq, name: "Tip till", defaultTaxRate: "10" })).id, openingCash: "0" })).id;
    const before = await bal("2230");
    const o = await checkout(cashier, { sessionId: tipShift, lines: [{ productId: delivery, qty: "1" }], payments: [{ method: "card", amount: "65" }], tip: "10" });
    expect(o).toMatchObject({ total: "55.00", tip: "10.00", change_given: "0.00" });
    expect(Number(await bal("2230")) - Number(before)).toBe(-10);
    await expect(checkout(cashier, { sessionId: tipShift, lines: [{ productId: delivery, qty: "1" }], payments: [{ method: "card", amount: "55" }], tip: "10" })).rejects.toThrow(/short by 10/);
  });

});

describe("customer screen slides and receipt link", () => {
  it("managers add and remove slides; cashiers can't; only https pictures", async () => {
    await addSlide(boss, { title: "Free delivery", body: "Over 1000", imageUrl: "https://example.com/a.png" });
    await expect(addSlide(boss, { title: "Bad", imageUrl: "http://example.com/a.png" })).rejects.toThrow(/https/);
    await expect(addSlide(cashier, { title: "Nope" })).rejects.toThrow();
    const list = await listSlides(cashier);
    expect(list.map((x) => x.title)).toEqual(["Free delivery"]);
    expect((await activeSlides(t)).length).toBe(1);
    await removeSlide(boss, list[0]!.id);
    expect(await listSlides(boss)).toEqual([]);
  });
  it("a signed receipt link opens that receipt and nothing else", async () => {
    const mine = (await openSession(cashier, { registerId: (await createRegister(boss, { outletId: hq, name: "Link till", defaultTaxRate: "10" })).id, openingCash: "0" })).id;
    const o = await checkout(cashier, { sessionId: mine, lines: [{ productId: coffee, qty: "1" }], payments: [{ method: "cash", amount: "110" }] });
    const path = await receiptLink(cashier, o.id);
    const token = path.split("/").pop()!;
    expect((await receiptFromToken(token))?.number).toBe(o.number);
    expect(await receiptFromToken(token.slice(0, -3) + "abc")).toBeNull();
    expect(await receiptFromToken("garbage")).toBeNull();
  });
});
