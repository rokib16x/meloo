import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { trialBalance } from "../modules/accounting/service";
import { listLocations, receiveStock } from "../modules/inventory/service";
import { checkout, createRegister, openSession } from "../modules/pos/service";
import { adjustLoyalty, giftBalance, issueGiftCard, listGiftCards, loyaltyBalances, saveLoyaltySetting } from "../modules/retail/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let hq: string, shift: string, soda: string, cust: string, giftCode: string;
let boss: Ctx, cashier: Ctx;
const sale = (payments: { method: "cash" | "gift_card" | "loyalty" | "card"; amount: string; reference?: string }[], customerId?: string) =>
  checkout(cashier, { sessionId: shift, customerId, lines: [{ productId: soda, qty: "1", unitPrice: "100" }], payments });
const bal = async (code: string) => Number((await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? 0);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("tender");
  await installModules(t, catalogue, ["retail", "pos", "inventory", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Inventory Manager", "Retail Manager", "POS Manager (stock)", "Chief Accountant"].map(id));
  cashier = await newUser(t, "cass");
  await setUserRoles(boss, cashier.userId, [id("Cashier (stock)")]);
  hq = await withTenant(t, rootOutletId);
  const unit = (await listUnits(boss)).units[0]!.id;
  soda = (await createProduct(boss, { sku: "SODA", name: "Soda", uomId: unit, salePrice: "100", cost: "40" })).id;
  await receiveStock(boss, { productId: soda, toLocationId: (await listLocations(boss)).find((l) => l.name === "Main stock")!.id, qty: "100", unitCost: "40" });
  cust = (await createParty(boss, { name: "Regular", isCustomer: true })).id;
  shift = (await openSession(cashier, { registerId: (await createRegister(boss, { outletId: hq, name: "Front", defaultTaxRate: "0" })).id, openingCash: "0" })).id;
  await saveLoyaltySetting(boss, { enabled: true, spendPerPoint: "10", pointValue: "2" });
});
afterAll(closePools);

describe("gift cards", () => {
  it("are sold as a liability, spent at the till, and can't be overspent or guessed", async () => {
    const card = await issueGiftCard(boss, { amount: "150", method: "cash", outletId: hq });
    giftCode = card.code;
    expect(giftCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(await giftBalance(cashier, giftCode.toLowerCase())).toBe("150.00");
    expect(await bal("2210")).toBe(-150); // we owe it
    await sale([{ method: "gift_card", amount: "100", reference: giftCode }]);
    expect(await giftBalance(boss, giftCode)).toBe("50.00");
    expect(await bal("2210")).toBe(-50); // owing less now; the sale itself is income
    await expect(sale([{ method: "gift_card", amount: "100", reference: giftCode }])).rejects.toThrow(/only has 50.00 left/);
    await expect(sale([{ method: "gift_card", amount: "100", reference: "NOPE-NOPE-NOPE" }])).rejects.toThrow(/wasn't found/);
    expect(await giftBalance(boss, giftCode)).toBe("50.00"); // a refused sale spends nothing
    // part gift card, rest cash
    const o = await sale([{ method: "gift_card", amount: "50", reference: giftCode }, { method: "cash", amount: "50" }]);
    expect(o.payments.map((p) => p.method).sort()).toEqual(["cash", "gift_card"]);
    expect(await giftBalance(boss, giftCode)).toBe("0.00");
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
  });
  it("can't pay more than the bill with a card, and only retail managers sell them", async () => {
    const c2 = await issueGiftCard(boss, { amount: "500", method: "card", outletId: hq });
    await expect(sale([{ method: "gift_card", amount: "300", reference: c2.code }])).rejects.toThrow(/can't pay more than the bill/);
    await expect(issueGiftCard(cashier, { amount: "10", method: "cash", outletId: hq })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listGiftCards(boss)).length).toBe(2);
  });
});

describe("paying with loyalty points", () => {
  it("spends points at their value, books the cost, and doesn't earn on the part paid with points", async () => {
    await adjustLoyalty(boss, { partyId: cust, points: 30, reason: "adjust" });
    await sale([{ method: "loyalty", amount: "40" }, { method: "cash", amount: "60" }], cust); // 40 / 2 = 20 points
    // 100 total less 40 paid in points = 60 earns 6 points
    expect((await loyaltyBalances(boss))[0]!.points).toBe(30 - 20 + 6);
    expect(await bal("5800")).toBe(40);
    await expect(sale([{ method: "loyalty", amount: "100" }], cust)).rejects.toThrow(/points, and 50 are needed/);
    await expect(sale([{ method: "loyalty", amount: "10" }, { method: "cash", amount: "90" }])).rejects.toThrow(/Choose the customer/);
    const tb = await trialBalance(boss);
    expect(tb.total_debit).toBe(tb.total_credit);
  });
});
