import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { trialBalance } from "../modules/accounting/service";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock, stockReport } from "../modules/inventory/service";
import { checkout, createRegister, getOrder, openSession, refundOrder } from "../modules/pos/service";
import { batchesFor } from "../modules/pos_stock/service";
import { createPrescription, dispensingRegister, getPrescription, listMedicines, listPrescriptions, setSchedule, voidPrescription } from "../modules/pharmacy/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, pharmacist: Ctx, cashier: Ctx, tech: Ctx;
let hq: string, para: string, amox: string, morph: string, syrup: string, pat: string, other: string;
let shiftP: string, shiftC: string, shiftB: string, main: string;
const TODAY = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const onHandLot = async (p: string, code: string) => Number((await stockReport(boss, { productId: p })).find((r) => r.lot_code === code)?.qty ?? 0);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("pharmacy");
  await installModules(t, catalogue, ["pharmacy", "pos", "inventory", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Products Manager", "Contacts Manager", "Inventory Manager", "POS Manager (stock)", "Pharmacist (counter)"].map(id));
  pharmacist = await newUser(t, "paula");
  cashier = await newUser(t, "cass");
  tech = await newUser(t, "tess");
  await setUserRoles(boss, pharmacist.userId, [id("Pharmacist (counter)")]);
  await setUserRoles(boss, cashier.userId, [id("Cashier (stock)")]);
  await setUserRoles(boss, tech.userId, [id("Pharmacy Technician")]);
  hq = await withTenant(t, rootOutletId);
  const u = (await listUnits(boss)).units;
  const unit = u.find((x) => x.name === "pcs")?.id ?? u[0]!.id;
  const mk = async (sku: string, name: string, price: string) => (await createProduct(boss, { sku, name, uomId: unit, cost: "10", salePrice: price, tracking: "lot_expiry" })).id;
  para = await mk("PCM", "Paracetamol 500", "5");
  amox = await mk("AMX", "Amoxicillin 500", "20");
  morph = await mk("MOR", "Morphine 10mg", "300");
  syrup = (await createProduct(boss, { sku: "SYR", name: "Delivery bag", uomId: unit, kind: "service", salePrice: "10" })).id;
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  const lot = (productId: string, lotCode: string, expiryDate: string, qty: string) => receiveStock(boss, { productId, toLocationId: main, qty, unitCost: "10", lotCode, expiryDate });
  await lot(para, "P1", day(400), "100");
  await lot(amox, "A-OLD", day(-1), "5"); // already expired
  await lot(amox, "A1", day(20), "10"); // expires first
  await lot(amox, "A2", day(300), "10");
  await lot(morph, "M1", day(200), "10");
  pat = (await createParty(boss, { name: "Pat Patient", isCustomer: true })).id;
  other = (await createParty(boss, { name: "Olly Other", isCustomer: true })).id;
  const reg = (await createRegister(boss, { outletId: hq, name: "Dispensary", defaultTaxRate: "0" })).id;
  const reg2 = (await createRegister(boss, { outletId: hq, name: "Front shop", defaultTaxRate: "0" })).id;
  const reg3 = (await createRegister(boss, { outletId: hq, name: "Back office", defaultTaxRate: "0" })).id;
  shiftP = (await openSession(pharmacist, { registerId: reg, openingCash: "0" })).id;
  shiftC = (await openSession(cashier, { registerId: reg2, openingCash: "0" })).id;
  shiftB = (await openSession(boss, { registerId: reg3, openingCash: "0" })).id;
});
afterAll(closePools);

describe("medicine setup", () => {
  it("only a pharmacist sets schedules, and only for stocked goods", async () => {
    await expect(setSchedule(tech, { productId: amox, schedule: "rx" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setSchedule(pharmacist, { productId: syrup, schedule: "rx" })).rejects.toThrow("stocked goods");
    await setSchedule(pharmacist, { productId: amox, schedule: "rx", genericName: "Amoxicillin", strength: "500 mg", form: "capsule" });
    await setSchedule(pharmacist, { productId: morph, schedule: "controlled" });
    expect((await listMedicines(tech)).map((m) => [m.name, m.schedule])).toEqual([["Morphine 10mg", "controlled"], ["Amoxicillin 500", "rx"]]);
  });
});

describe("prescriptions", () => {
  it("are entered by a technician and valid for a set number of days", async () => {
    await expect(createPrescription(tech, { outletId: hq, patientId: pat, prescriberName: "Dr Rao", issuedOn: TODAY, lines: [{ productId: para, qty: "1" }] })).rejects.toThrow("isn't set up as a medicine");
    const rx = await createPrescription(tech, { outletId: hq, patientId: pat, prescriberName: "Dr Rao", prescriberReg: "BMDC-1234", issuedOn: TODAY, validDays: 30, lines: [{ productId: amox, qty: "10", directions: "1 capsule 3 times a day" }] });
    expect(rx).toMatchObject({ number: "RX-00001", state: "active", valid_until: day(30), patient_name: "Pat Patient" });
    expect(rx.lines[0]).toMatchObject({ qty_prescribed: "10.000000", remaining: "10.000000" });
  });
});

describe("selling medicine", () => {
  let rxLine: string, rxId: string;
  beforeAll(async () => {
    const rx = (await listPrescriptions(tech, { patientId: pat }))[0]!;
    rxId = rx.id;
    rxLine = rx.lines[0]!.id;
  });
  const sale = (c: Ctx, shift: string, lines: { productId: string; qty: string; extra?: Record<string, string> }[], customerId?: string, amount = "1000") =>
    checkout(c, { sessionId: shift, customerId, lines, payments: [{ method: "cash", amount }] });

  it("over-the-counter medicine sells to anyone", async () => {
    const o = await sale(cashier, shiftC, [{ productId: para, qty: "2" }]);
    expect(o.total).toBe("10.00");
  });

  it("prescription medicine needs a pharmacist and a prescription line", async () => {
    await expect(sale(cashier, shiftC, [{ productId: amox, qty: "1" }])).rejects.toThrow("Only a pharmacist");
    await expect(sale(pharmacist, shiftP, [{ productId: amox, qty: "1" }])).rejects.toThrow("needs a prescription");
    await expect(sale(pharmacist, shiftP, [{ productId: para, qty: "1", extra: { rxLineId: rxLine } }])).rejects.toThrow("different medicine");
  });

  it("checks the prescription: product, quantity left, patient, expiry, cancelled", async () => {
    const q = (qty: string) => sale(pharmacist, shiftP, [{ productId: amox, qty, extra: { rxLineId: rxLine } }]);
    await expect(sale(pharmacist, shiftP, [{ productId: morph, qty: "1", extra: { rxLineId: rxLine } }], pat)).rejects.toThrow("is not for Morphine");
    await expect(q("11")).rejects.toThrow("Only 10 of Amoxicillin");
    await expect(sale(pharmacist, shiftP, [{ productId: amox, qty: "6", extra: { rxLineId: rxLine } }, { productId: amox, qty: "6", extra: { rxLineId: rxLine } }])).rejects.toThrow("Only 10 of Amoxicillin");
    const old = await createPrescription(tech, { outletId: hq, patientId: pat, prescriberName: "Dr Old", issuedOn: day(-60), validDays: 30, lines: [{ productId: amox, qty: "5" }] });
    await expect(sale(pharmacist, shiftP, [{ productId: amox, qty: "1", extra: { rxLineId: old.lines[0]!.id } }])).rejects.toThrow("expired on");
    expect(old.state).toBe("expired");
    const gone = await createPrescription(tech, { outletId: hq, patientId: pat, prescriberName: "Dr Gone", issuedOn: TODAY, lines: [{ productId: amox, qty: "5" }] });
    await expect(voidPrescription(tech, gone.id)).rejects.toBeInstanceOf(ForbiddenError);
    await voidPrescription(pharmacist, gone.id, "wrong patient");
    await expect(sale(pharmacist, shiftP, [{ productId: amox, qty: "1", extra: { rxLineId: gone.lines[0]!.id } }])).rejects.toThrow("cancelled");
  });

  it("dispenses by first-expiry-first-out and skips expired batches", async () => {
    expect((await batchesFor(pharmacist, hq, amox)).map((b) => [b.code, b.expired, b.daysLeft])).toEqual([["A-OLD", true, -1], ["A1", false, 20], ["A2", false, 300]]);
    const o = await sale(pharmacist, shiftP, [{ productId: amox, qty: "4", extra: { rxLineId: rxLine } }]);
    expect(o.total).toBe("80.00");
    expect(await onHandLot(amox, "A1")).toBe(6);
    expect(await onHandLot(amox, "A-OLD")).toBe(5); // expired stock stays put
    const rx = await getPrescription(tech, rxId);
    expect(rx.lines[0]).toMatchObject({ qty_dispensed: "4.000000", remaining: "6.000000" });
  });

  it("a chosen batch is honoured; an expired batch is refused", async () => {
    const lots = await batchesFor(pharmacist, hq, amox);
    const a2 = lots.find((b) => b.code === "A2")!.lotId!;
    const old = lots.find((b) => b.code === "A-OLD")!.lotId!;
    await expect(sale(pharmacist, shiftP, [{ productId: amox, qty: "1", extra: { rxLineId: rxLine, lotId: old } }])).rejects.toThrow("enough stock");
    await sale(pharmacist, shiftP, [{ productId: amox, qty: "2", extra: { rxLineId: rxLine, lotId: a2 } }]);
    expect(await onHandLot(amox, "A2")).toBe(8);
    expect(await onHandLot(amox, "A1")).toBe(6);
  });

  it("a refund gives the quantity back on the prescription", async () => {
    const o = (await dispensingRegister(pharmacist, { from: TODAY, to: TODAY }))[0]!;
    const orders = await withTenant(t, (tx) => tx.query("SELECT id FROM pos_order WHERE number = $1", [o.receipt]));
    const order = await getOrder(pharmacist, orders.rows[0].id);
    await refundOrder(boss, { orderId: order.id, sessionId: shiftB, lines: [{ lineId: order.lines[0]!.id, qty: "1" }] });
    const rx = await getPrescription(tech, rxId);
    expect(Number(rx.lines[0]!.qty_dispensed)).toBe(5); // 4 + 2 - 1
  });

  it("controlled medicine goes only to the patient on the prescription, and is logged with batch and pharmacist", async () => {
    await setSchedule(pharmacist, { productId: para, schedule: "otc" });
    const rx = await createPrescription(tech, { outletId: hq, patientId: pat, prescriberName: "Dr Rao", issuedOn: TODAY, lines: [{ productId: morph, qty: "3" }] });
    const line = rx.lines[0]!.id;
    await expect(sale(pharmacist, shiftP, [{ productId: morph, qty: "1", extra: { rxLineId: line } }])).rejects.toThrow("controlled medicine");
    await expect(sale(pharmacist, shiftP, [{ productId: morph, qty: "1", extra: { rxLineId: line } }], other)).rejects.toThrow("controlled medicine");
    await sale(pharmacist, shiftP, [{ productId: morph, qty: "1", extra: { rxLineId: line } }], pat);
    const reg = await dispensingRegister(pharmacist, { from: TODAY, to: TODAY, controlledOnly: true });
    expect(reg).toHaveLength(1);
    expect(reg[0]).toMatchObject({ product_name: "Morphine 10mg", patient_name: "Pat Patient", prescriber_reg: null, qty: "1.000000", schedule: "controlled" });
    expect(reg[0]!.batches).toContain("M1");
    expect(reg[0]!.pharmacist).toBeTruthy();
    expect((await dispensingRegister(pharmacist, { from: TODAY, to: TODAY })).length).toBeGreaterThan(1);
  });

  it("the books agree: stock cost and sales were posted", async () => {
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
  });
});
