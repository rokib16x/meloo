import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock } from "../modules/inventory/service";
import { checkout, createRegister, openSession, quotePrices, refundOrder, getOrder } from "../modules/pos/service";
import { adjustLoyalty, createPromo, loyaltyBalances, saveLoyaltySetting, setPromoActive, listPromos } from "../modules/retail/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, hq: string, shift: string, soda: string, cust: string;
let boss: Ctx, cashier: Ctx;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("promo");
  await installModules(t, catalogue, ["retail", "pos", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Inventory Manager", "Retail Manager", "POS Manager (stock)"].map(id));
  cashier = await newUser(t, "cass");
  await setUserRoles(boss, cashier.userId, [id("Cashier (stock)")]);
  hq = await withTenant(t, rootOutletId);
  const unit = (await listUnits(boss)).units[0]!.id;
  soda = (await createProduct(boss, { sku: "SODA", name: "Soda", uomId: unit, salePrice: "100" })).id;
  const main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  await receiveStock(boss, { productId: soda, toLocationId: main, qty: "500", unitCost: "60" });
  cust = (await createParty(boss, { name: "Regular", isCustomer: true })).id;
  const reg = (await createRegister(boss, { outletId: hq, name: "Front", defaultTaxRate: "0" })).id;
  shift = (await openSession(cashier, { registerId: reg, openingCash: "0" })).id;
});
afterAll(closePools);

describe("promotions", () => {
  it("applies from the minimum quantity, picks the best, and stops when off", async () => {
    await createPromo(boss, { name: "10% off", productId: soda, kind: "percent", value: "10" });
    await createPromo(boss, { name: "Bulk 25 off", productId: soda, kind: "amount", value: "25", minQty: "6" });
    expect(await quotePrices(cashier, { outletId: hq, lines: [{ productId: soda, qty: "1" }] })).toEqual(["90.0000"]);
    expect(await quotePrices(cashier, { outletId: hq, lines: [{ productId: soda, qty: "6" }] })).toEqual(["75.0000"]);
    for (const p of await listPromos(boss)) await setPromoActive(boss, p.id, false);
    expect(await quotePrices(cashier, { outletId: hq, lines: [{ productId: soda, qty: "6" }] })).toEqual(["100.0000"]);
  });
  it("only a retail manager can add one", async () => {
    await expect(createPromo(cashier, { name: "x", productId: soda, kind: "percent", value: "5" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createPromo(boss, { name: "x", productId: soda, kind: "percent", value: "150" })).rejects.toThrow(/100/);
  });
});

describe("loyalty", () => {
  it("earns points on a sale, takes them back on a refund, and won't overspend", async () => {
    await saveLoyaltySetting(boss, { enabled: true, spendPerPoint: "100", pointValue: "2" });
    const sale = await checkout(cashier, { sessionId: shift, customerId: cust, lines: [{ productId: soda, qty: "5", unitPrice: "100" }], payments: [{ method: "cash", amount: "500" }] });
    expect((await loyaltyBalances(boss))[0]).toMatchObject({ name: "Regular", points: 5, value: "10.00" });
    await checkout(cashier, { sessionId: shift, lines: [{ productId: soda, qty: "5", unitPrice: "100" }], payments: [{ method: "cash", amount: "500" }] });
    expect((await loyaltyBalances(boss))[0]!.points).toBe(5); // no customer, no points
    await adjustLoyalty(boss, { partyId: cust, points: 3, reason: "redeem" });
    await expect(adjustLoyalty(boss, { partyId: cust, points: 10, reason: "redeem" })).rejects.toThrow(/only have 2/);
    const full = await getOrder(cashier, sale.id);
    const reg2 = (await createRegister(boss, { outletId: hq, name: "Back", defaultTaxRate: "0" })).id;
    const bossShift = (await openSession(boss, { registerId: reg2, openingCash: "0" })).id;
    await refundOrder(boss, { orderId: sale.id, sessionId: bossShift, method: "cash", lines: full.lines.map((l) => ({ lineId: l.id, qty: l.qty, restock: true })) });
    expect((await loyaltyBalances(boss)).find((b) => b.name === "Regular")?.points ?? 0).toBe(-3);
  });
});

describe("coupon codes", () => {
  it("apply only when typed, can be capped, and are refused when unknown or useless", async () => {
    const p = await createProduct(boss, { sku: "CPN", name: "Coupon item", uomId: (await listUnits(boss)).units[0]!.id, salePrice: "100", kind: "service" });
    await createPromo(boss, { name: "Welcome 20", code: "welcome20", maxUses: 1, productId: p.id, kind: "percent", value: "20" });
    await expect(createPromo(boss, { name: "dup", code: "WELCOME20", productId: p.id, kind: "percent", value: "5" })).rejects.toThrow(/already used/);
    expect(await quotePrices(cashier, { outletId: hq, lines: [{ productId: p.id, qty: "1" }] })).toEqual(["100.0000"]);
    expect(await quotePrices(cashier, { outletId: hq, coupons: ["welcome20"], lines: [{ productId: p.id, qty: "1" }] })).toEqual(["80.0000"]);
    const sale = (coupons: string[]) => checkout(cashier, { sessionId: shift, coupons, lines: [{ productId: p.id, qty: "1" }], payments: [{ method: "cash", amount: "100" }] });
    await expect(sale(["NOPE"])).rejects.toThrow(/isn't valid/);
    const o = await sale(["welcome20"]);
    expect(o.total).toBe("80.00");
    await expect(sale(["WELCOME20"])).rejects.toThrow(/used up/);
    expect((await sale([])).total).toBe("100.00");
    await createPromo(boss, { name: "Other", code: "OTHER5", productId: soda, kind: "percent", value: "5" });
    await expect(sale(["OTHER5"])).rejects.toThrow(/doesn't apply/);
  });
});
