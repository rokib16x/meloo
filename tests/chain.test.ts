import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { generateRoyaltyInvoice, listRoyaltyRuns } from "../modules/chain_billing/service";
import {
  applyPricePush, assignMenu, cancelPricePush, createGroup, createMenu, createPricePush, franchiseReport, listChainOutlets, listGroups, listMenus, listPricePushes, pricesForProduct,
  setGroupMembers, setMenuItems, setOutletTerms,
} from "../modules/chain/service";
import { checkout, closeSession, createRegister, openSession, quotePrices, refundOrder } from "../modules/pos/service";
import { createPriceList, setPrice } from "../modules/retail/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { createOutlet, rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, cashierA: Ctx, franchisee: Ctx, reader: Ctx;
let hq: string, dhaka: string, ctg: string, gulshan: string, dhanmondi: string, agrabad: string, airport: string;
let burger: string, fries: string, shake: string, fran1: string, fran2: string;
let regG: string, regD: string, regA: string, shiftG: string, shiftD: string, shiftA: string;
const TODAY = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const sell = (c: Ctx, shift: string, lines: { productId: string; qty: string }[], amount: string) => checkout(c, { sessionId: shift, lines, payments: [{ method: "cash", amount }] });

beforeAll(async () => {
  await freshDb();
  t = await newTenant("chain");
  await installModules(t, catalogue, ["chain", "pos", "billing", "accounting", "retail"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  hq = await withTenant(t, rootOutletId);
  dhaka = await createOutlet(boss, { parentId: hq, kind: "region", name: "Dhaka" });
  ctg = await createOutlet(boss, { parentId: hq, kind: "region", name: "Chattogram" });
  gulshan = await createOutlet(boss, { parentId: dhaka, kind: "outlet", name: "Gulshan" });
  dhanmondi = await createOutlet(boss, { parentId: dhaka, kind: "outlet", name: "Dhanmondi" });
  airport = await createOutlet(boss, { parentId: dhaka, kind: "outlet", name: "Airport" });
  agrabad = await createOutlet(boss, { parentId: ctg, kind: "outlet", name: "Agrabad" });
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Products Manager", "Contacts Manager", "Billing Manager", "Chain Manager", "POS Manager", "Retail Manager"].map(id));
  cashierA = await newUser(t, "cass");
  franchisee = await newUser(t, "fran");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, cashierA.userId, [id("Cashier")]);
  await setUserRoles(boss, franchisee.userId, [{ roleId: id("Franchisee"), scopeId: gulshan }, { roleId: id("Franchisee"), scopeId: dhanmondi }]);
  await setUserRoles(boss, reader.userId, [id("Chain Reader")]);
  const u = (await listUnits(boss)).units;
  const unit = u.find((x) => x.name === "pcs")?.id ?? u[0]!.id;
  const mk = async (sku: string, name: string, price: string) => (await createProduct(boss, { sku, name, uomId: unit, kind: "service", salePrice: price })).id;
  burger = await mk("BRG", "Burger", "200");
  fries = await mk("FRY", "Fries", "100");
  shake = await mk("SHK", "Shake", "150");
  fran1 = (await createParty(boss, { name: "Rahman Foods", isCustomer: true })).id;
  fran2 = (await createParty(boss, { name: "Ctg Eats", isCustomer: true })).id;
  const rg = async (o: string, n: string) => (await createRegister(boss, { outletId: o, name: n, defaultTaxRate: "0" })).id;
  regG = await rg(gulshan, "G1");
  regD = await rg(dhanmondi, "D1");
  regA = await rg(agrabad, "A1");
  shiftG = (await openSession(boss, { registerId: regG, openingCash: "0" })).id;
  shiftD = (await openSession(boss, { registerId: regD, openingCash: "0" })).id;
  shiftA = (await openSession(boss, { registerId: regA, openingCash: "0" })).id;
});
afterAll(closePools);

describe("groups and franchise terms", () => {
  it("groups collect outlets across regions", async () => {
    const g = (await createGroup(boss, { name: "Franchise partners" })).id;
    await expect(createGroup(boss, { name: "Franchise partners" })).rejects.toThrow("already exists");
    await setGroupMembers(boss, g, [gulshan, dhanmondi, agrabad]);
    expect((await listGroups(reader))[0]!.outlets.map((o) => o.name)).toEqual(["Agrabad", "Dhanmondi", "Gulshan"]);
    await expect(createGroup(reader, { name: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("franchise terms need a franchisee and are for outlets only", async () => {
    await expect(setOutletTerms(boss, { outletId: gulshan, ownership: "franchise", royaltyPct: "5" })).rejects.toThrow("Choose the franchisee");
    await expect(setOutletTerms(boss, { outletId: gulshan, ownership: "company", royaltyPct: "5" })).rejects.toThrow("don't pay royalties");
    await expect(setOutletTerms(boss, { outletId: dhaka, ownership: "franchise", franchiseeId: fran1 })).rejects.toThrow("on outlets");
    await expect(setOutletTerms(reader, { outletId: gulshan, ownership: "franchise", franchiseeId: fran1 })).rejects.toBeInstanceOf(ForbiddenError);
    await setOutletTerms(boss, { outletId: gulshan, ownership: "franchise", franchiseeId: fran1, royaltyPct: "5", marketingPct: "2" });
    await setOutletTerms(boss, { outletId: dhanmondi, ownership: "franchise", franchiseeId: fran1, royaltyPct: "5", marketingPct: "2" });
    await setOutletTerms(boss, { outletId: agrabad, ownership: "franchise", franchiseeId: fran2, royaltyPct: "4", marketingPct: "0" });
    const all = await listChainOutlets(boss);
    expect(all.map((o) => [o.name, o.ownership])).toEqual([["Agrabad", "franchise"], ["Airport", "company"], ["Dhanmondi", "franchise"], ["Gulshan", "franchise"]]);
  });
});

describe("price pushes", () => {
  let push: string;
  it("a draft changes nothing; pushing applies from its start date to its outlets only", async () => {
    const p = await createPricePush(boss, { name: "Burger up", effectiveFrom: TODAY, outletIds: [gulshan], groupIds: [(await listGroups(boss))[0]!.id], lines: [{ productId: burger, price: "220" }] });
    push = p.id;
    expect(p).toMatchObject({ number: "PP-00001", status: "draft" });
    expect(p.outlets.map((o) => o.name)).toEqual(["Agrabad", "Dhanmondi", "Gulshan"]);
    expect((await pricesForProduct(boss, burger)).every((x) => x.price === "200.0000" || x.price === "200.00")).toBe(true);
    await expect(applyPricePush(reader, push)).rejects.toBeInstanceOf(ForbiddenError);
    await applyPricePush(boss, push);
    await expect(applyPricePush(boss, push)).rejects.toThrow("already pushed");
    const prices = Object.fromEntries((await pricesForProduct(boss, burger)).map((x) => [x.outlet_name, Number(x.price)]));
    expect(prices).toEqual({ Agrabad: 220, Airport: 200, Dhanmondi: 220, Gulshan: 220 });
  });

  it("the till charges the pushed price; other outlets keep the normal one", async () => {
    expect(await quotePrices(boss, { outletId: gulshan, lines: [{ productId: burger, qty: "1" }] })).toEqual(["220.0000"]);
    expect(await quotePrices(boss, { outletId: airport, lines: [{ productId: burger, qty: "1" }] })).toEqual(["200.00"].map(() => expect.stringMatching(/^200/)));
  });

  it("a future push waits for its date; a cancelled push stops applying", async () => {
    const later = await createPricePush(boss, { name: "Next week", effectiveFrom: day(7), allOutlets: true, lines: [{ productId: fries, price: "120" }] });
    await applyPricePush(boss, later.id);
    expect((await pricesForProduct(boss, fries)).every((x) => Number(x.price) === 100)).toBe(true);
    const now = await createPricePush(boss, { name: "Shake deal", effectiveFrom: TODAY, outletIds: [gulshan], lines: [{ productId: shake, price: "99" }] });
    await applyPricePush(boss, now.id);
    expect(await quotePrices(boss, { outletId: gulshan, lines: [{ productId: shake, qty: "1" }] })).toEqual(["99.0000"]);
    await cancelPricePush(boss, now.id);
    expect(Number((await quotePrices(boss, { outletId: gulshan, lines: [{ productId: shake, qty: "1" }] }))[0])).toBe(150);
    await expect(cancelPricePush(boss, now.id)).rejects.toThrow("already cancelled");
    await expect(applyPricePush(boss, now.id)).rejects.toThrow("cancelled");
    expect((await listPricePushes(reader)).length).toBe(3);
  });

  it("a later push for the same outlet wins; a price list still beats a push", async () => {
    const second = await createPricePush(boss, { name: "Burger again", effectiveFrom: TODAY, outletIds: [gulshan], lines: [{ productId: burger, price: "240" }] });
    await applyPricePush(boss, second.id);
    expect(await quotePrices(boss, { outletId: gulshan, lines: [{ productId: burger, qty: "1" }] })).toEqual(["240.0000"]);
    const list = (await createPriceList(boss, { name: "Everyday", isDefault: true })).id;
    await setPrice(boss, { listId: list, productId: burger, price: "180" });
    expect(await quotePrices(boss, { outletId: gulshan, lines: [{ productId: burger, qty: "1" }] })).toEqual(["180.0000"]);
    expect(await quotePrices(boss, { outletId: airport, lines: [{ productId: burger, qty: "1" }] })).toEqual(["180.0000"]);
  });

  it("validation", async () => {
    await expect(createPricePush(boss, { name: "x", effectiveFrom: TODAY, lines: [{ productId: burger, price: "1" }] })).rejects.toThrow("Choose at least one outlet");
    await expect(createPricePush(boss, { name: "x", effectiveFrom: TODAY, allOutlets: true, lines: [{ productId: burger, price: "1" }, { productId: burger, price: "2" }] })).rejects.toThrow("twice");
    const old = await createPricePush(boss, { name: "Past", effectiveFrom: day(-3), allOutlets: true, lines: [{ productId: burger, price: "1" }] });
    await expect(applyPricePush(boss, old.id)).rejects.toThrow("start date has passed");
  });
});

describe("central menus", () => {
  it("an outlet on a menu sells only what is on it", async () => {
    const m = (await createMenu(boss, { name: "Airport menu", productIds: [burger, shake] })).id;
    await assignMenu(boss, m, [airport]);
    const regAir = (await createRegister(boss, { outletId: airport, name: "AP1", defaultTaxRate: "0" })).id;
    const shiftAir = (await openSession(boss, { registerId: regAir, openingCash: "0" })).id;
    await expect(sell(boss, shiftAir, [{ productId: fries, qty: "1" }], "100")).rejects.toThrow("isn't on this outlet's menu");
    expect((await sell(boss, shiftAir, [{ productId: burger, qty: "1" }], "180")).total).toBe("180.00");
    await setMenuItems(boss, m, [burger, shake, fries]);
    expect((await sell(boss, shiftAir, [{ productId: fries, qty: "1" }], "100")).total).toBe("100.00");
    expect((await listMenus(reader))[0]).toMatchObject({ name: "Airport menu" });
    await assignMenu(boss, null, [airport]);
    await closeSession(boss, { sessionId: shiftAir, countedCash: "280" });
  });
});

describe("franchise reporting", () => {
  it("sales net of refunds, royalty and marketing fees per outlet and franchisee", async () => {
    // Gulshan: burger 180 (list) x2 = 360, one refunded. Dhanmondi: 200 + 100 = 300. Agrabad: 2 x 180 = 360.
    const g = await sell(boss, shiftG, [{ productId: burger, qty: "2" }], "360");
    await refundOrder(boss, { orderId: g.id, sessionId: shiftG, method: "cash", lines: [{ lineId: g.lines[0]!.id, qty: "1" }] });
    await sell(boss, shiftD, [{ productId: burger, qty: "1" }, { productId: fries, qty: "1" }], "280");
    await sell(boss, shiftA, [{ productId: burger, qty: "2" }], "360");
    const r = await franchiseReport(boss, { from: TODAY, to: TODAY });
    const row = (n: string) => r.rows.find((x) => x.outlet_name === n)!;
    expect(row("Gulshan")).toMatchObject({ orders: 1, net_sales: "180.00", royalty: "9.00", marketing: "3.60", fees: "12.60", franchisee_name: "Rahman Foods" });
    expect(row("Dhanmondi")).toMatchObject({ net_sales: "280.00", royalty: "14.00", marketing: "5.60" });
    expect(row("Agrabad")).toMatchObject({ net_sales: "360.00", royalty: "14.40", marketing: "0.00", avg_ticket: "360.00" });
    expect(row("Airport")).toMatchObject({ ownership: "company", fees: "0.00" });
    expect(r.totals.net_sales).toBe("1100.00"); // 180 + 280 + 360 + 280 at the company-owned airport
    expect(r.by_franchisee.map((x) => [x.franchisee_name, x.outlets, x.net_sales, x.fees])).toEqual([["Rahman Foods", 2, "460.00", "32.20"], ["Ctg Eats", 1, "360.00", "14.40"]]);
    expect((await franchiseReport(boss, { from: TODAY, to: TODAY, ownership: "company" })).rows.map((x) => x.outlet_name)).toEqual(["Airport"]);
  });

  it("a franchisee sees only the outlets they are scoped to", async () => {
    const r = await franchiseReport(franchisee, { from: TODAY, to: TODAY });
    expect(r.rows.map((x) => x.outlet_name).sort()).toEqual(["Dhanmondi", "Gulshan"]);
    expect(r.totals.net_sales).toBe("460.00");
    await expect(listGroups(franchisee)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listPricePushes(franchisee)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(franchiseReport(cashierA, { from: TODAY, to: TODAY })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("drafts the royalty invoice once per period", async () => {
    const inv = await generateRoyaltyInvoice(boss, { franchiseeId: fran1, from: TODAY, to: TODAY });
    expect(inv).toMatchObject({ kind: "out_invoice", status: "draft", party_id: fran1 });
    expect(Number(inv.total)).toBeCloseTo(32.2, 2);
    await expect(generateRoyaltyInvoice(boss, { franchiseeId: fran1, from: TODAY, to: TODAY })).rejects.toThrow("already been billed");
    await expect(generateRoyaltyInvoice(boss, { franchiseeId: await createParty(boss, { name: "No outlets", isCustomer: true }).then((p) => p.id), from: TODAY, to: TODAY })).rejects.toThrow("no franchised outlets");
    expect((await listRoyaltyRuns(boss))[0]).toMatchObject({ franchisee_name: "Rahman Foods", fees: "32.20" });
    await expect(generateRoyaltyInvoice(reader, { franchiseeId: fran2, from: TODAY, to: TODAY })).rejects.toBeInstanceOf(ForbiddenError);
  });
});
