import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { trialBalance } from "../modules/accounting/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock, stockReport } from "../modules/inventory/service";
import { closeSession, createRegister, openSession } from "../modules/pos/service";
import {
  addLine, addModifier, advanceTicket, attachGroup, setTicketStatus, createModifierGroup, createTable, getTab, listOpenTabs, listRecipes, listTables, listTickets, menu, moveTab,
  openTab, payTab, saveRecipe, sendToKitchen, setLineQty, setStation, voidLine, voidTab,
} from "../modules/restaurant/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, waiter: Ctx, kitchen: Ctx;
let hq: string, t1: string, t2: string, shift: string;
let latte: string, burger: string, cola: string, milk: string, beans: string, beef: string, bun: string;
let oat: string, whole: string, shot: string, cheese: string;
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";
const onHand = async (p: string) => (await stockReport(boss, { productId: p })).reduce((n, r) => n + Number(r.qty), 0);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("resto");
  await installModules(t, catalogue, ["restaurant", "inventory", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Products Manager", "Inventory Manager", "Restaurant Manager (stock)", "POS Manager (stock)"].map(id));
  waiter = await newUser(t, "wanda");
  kitchen = await newUser(t, "kai");
  await setUserRoles(boss, waiter.userId, [id("Waiter (stock)")]);
  await setUserRoles(boss, kitchen.userId, [id("Kitchen")]);
  hq = await withTenant(t, rootOutletId);
  const u = (await listUnits(boss)).units;
  const unit = u.find((x) => x.name === "pcs")?.id ?? u[0]!.id;
  const mk = async (sku: string, name: string, kind: "goods" | "service", cost: string, price = "0") => (await createProduct(boss, { sku, name, uomId: unit, kind, cost, salePrice: price })).id;
  latte = await mk("LAT", "Latte", "service", "0", "200");
  burger = await mk("BRG", "Burger", "service", "0", "500");
  cola = await mk("COL", "Cola", "service", "0", "100");
  milk = await mk("MLK", "Milk", "goods", "10");
  beans = await mk("BEA", "Beans", "goods", "20");
  beef = await mk("BEF", "Beef patty", "goods", "100");
  bun = await mk("BUN", "Bun", "goods", "20");
  const main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  for (const [p, q, c] of [[milk, "10", "10"], [beans, "5", "20"], [beef, "5", "100"], [bun, "5", "20"]] as const) await receiveStock(boss, { productId: p, toLocationId: main, qty: q, unitCost: c });
  await saveRecipe(boss, { productId: latte, lines: [{ productId: milk, qty: "0.25" }, { productId: beans, qty: "0.1" }] });
  await saveRecipe(boss, { productId: burger, lines: [{ productId: beef, qty: "1" }, { productId: bun, qty: "1" }] });
  await setStation(boss, cola, "bar");
  const milkType = (await createModifierGroup(boss, { name: "Milk type", minSelect: 1, maxSelect: 1 })).id;
  whole = (await addModifier(boss, { groupId: milkType, name: "Whole" })).id;
  oat = (await addModifier(boss, { groupId: milkType, name: "Oat", extraPrice: "30" })).id;
  const extras = (await createModifierGroup(boss, { name: "Extras", minSelect: 0, maxSelect: 2 })).id;
  shot = (await addModifier(boss, { groupId: extras, name: "Extra shot", extraPrice: "40", ingredients: [{ productId: beans, qty: "0.1" }] })).id;
  cheese = (await addModifier(boss, { groupId: extras, name: "Cheese", extraPrice: "25" })).id;
  await attachGroup(boss, latte, milkType);
  await attachGroup(boss, latte, extras);
  t1 = (await createTable(boss, { outletId: hq, name: "T1", seats: 4 })).id;
  t2 = (await createTable(boss, { outletId: hq, name: "T2", seats: 2 })).id;
  const reg = (await createRegister(boss, { outletId: hq, name: "Counter", defaultTaxRate: "10" })).id;
  shift = (await openSession(waiter, { registerId: reg, openingCash: "0" })).id;
});
afterAll(closePools);

describe("setup", () => {
  it("only managers set up tables, choices and recipes", async () => {
    await expect(createTable(waiter, { outletId: hq, name: "T9" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createModifierGroup(waiter, { name: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveRecipe(waiter, { productId: latte, lines: [{ productId: milk, qty: "1" }] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createTable(boss, { outletId: hq, name: "T1" })).rejects.toThrow("already exists");
  });

  it("a menu item must be a service and ingredients must be goods", async () => {
    await expect(saveRecipe(boss, { productId: milk, lines: [{ productId: beans, qty: "1" }] })).rejects.toThrow("must be a Service product");
    await expect(saveRecipe(boss, { productId: latte, lines: [{ productId: cola, qty: "1" }] })).rejects.toThrow("not a stocked ingredient");
  });

  it("recipes show cost per serving and what is left of the price", async () => {
    const r = (await listRecipes(boss)).find((x) => x.product_name === "Latte")!;
    expect(r.cost_per_serving).toBe("4.50"); // 0.25 x 10 + 0.1 x 20
    expect(r.margin).toBe("195.50");
  });

  it("the menu lists each item with its choices", async () => {
    const m = (await menu(waiter)).find((x) => x.name === "Latte")!;
    expect(m.groups.map((g) => g.name).sort()).toEqual(["Extras", "Milk type"]);
    expect((await menu(waiter)).find((x) => x.name === "Cola")!.station).toBe("bar");
  });
});

describe("tabs and choices", () => {
  let tab: string;
  it("a table has one open tab; takeaway has none", async () => {
    tab = (await openTab(waiter, { outletId: hq, tableId: t1, guests: 2 })).id;
    await expect(openTab(waiter, { outletId: hq, tableId: t1 })).rejects.toThrow("already has an open tab");
    const takeaway = await openTab(waiter, { outletId: hq });
    expect(takeaway.table_id).toBeNull();
    await voidTab(waiter, takeaway.id);
    expect((await listTables(waiter)).find((x) => x.id === t1)!.tab_id).toBe(tab);
    expect((await listOpenTabs(waiter)).length).toBe(1);
  });

  it("checks the choices and adds their extras to the price", async () => {
    await expect(addLine(waiter, { tabId: tab, productId: latte })).rejects.toThrow("Choose one for Milk type");
    await expect(addLine(waiter, { tabId: tab, productId: burger, modifierIds: [cheese] })).rejects.toThrow("isn't offered with Burger");
    await expect(addLine(waiter, { tabId: tab, productId: latte, modifierIds: [whole, oat] })).rejects.toThrow("allows at most 1");
    const l = await addLine(waiter, { tabId: tab, productId: latte, modifierIds: [oat, shot], note: "extra hot" });
    expect(l.unit_price).toBe("270.0000"); // 200 + 30 + 40
    expect(l.modifiers.map((m) => m.name).sort()).toEqual(["Extra shot", "Oat"]);
  });

  it("changes quantities until the kitchen has the item", async () => {
    const l = (await getTab(waiter, tab)).lines[0]!;
    await setLineQty(waiter, l.id, "2");
    expect((await getTab(waiter, tab)).lines[0]!.qty).toBe("2.000000");
    await addLine(waiter, { tabId: tab, productId: burger });
    await addLine(waiter, { tabId: tab, productId: cola });
    expect((await getTab(waiter, tab)).subtotal).toBe("1140.00"); // 2 x 270 + 500 + 100
  });

  it("kitchen waiters can't take orders; the tab moves tables", async () => {
    await expect(openTab(kitchen, { outletId: hq, tableId: t2 })).rejects.toBeInstanceOf(ForbiddenError);
    await moveTab(waiter, tab, t2);
    expect((await listTables(waiter)).find((x) => x.id === t2)!.tab_id).toBe(tab);
    await moveTab(waiter, tab, t1);
  });

  describe("kitchen tickets", () => {
    it("sending splits one ticket per station", async () => {
      const made = await sendToKitchen(waiter, tab);
      expect(made.map((m) => m.station).sort()).toEqual(["bar", "kitchen"]);
      await expect(sendToKitchen(waiter, tab)).rejects.toThrow("nothing new");
      const k = (await listTickets(kitchen, { station: "kitchen" }))[0]!;
      expect(k.lines.map((l) => [l.item_name, l.options, l.note])).toEqual(expect.arrayContaining([["Latte", "Extra shot, Oat", "extra hot"], ["Burger", null, null]]));
      expect(k.table_name).toBe("T1");
      expect((await listTickets(kitchen, { station: "bar" }))[0]!.lines.map((l) => l.item_name)).toEqual(["Cola"]);
    });

    it("tickets advance new, preparing, ready, served", async () => {
      const bar = (await listTickets(kitchen, { station: "bar" }))[0]!;
      expect((await advanceTicket(kitchen, bar.id)).status).toBe("preparing");
      // Dragging a ticket on the board can skip ahead or go back a step (a mistake), and a ticket that is no longer ready has no ready time.
      expect((await setTicketStatus(kitchen, bar.id, "ready")).status).toBe("ready");
      expect((await setTicketStatus(kitchen, bar.id, "new")).status).toBe("new");
      await expect(setTicketStatus(kitchen, bar.id, "served" as "new")).rejects.toThrow("Choose a column");
      expect((await setTicketStatus(kitchen, bar.id, "preparing")).status).toBe("preparing");
      expect((await advanceTicket(kitchen, bar.id)).status).toBe("ready");
      expect((await advanceTicket(kitchen, bar.id)).status).toBe("served");
      await expect(advanceTicket(kitchen, bar.id)).rejects.toThrow("already served");
      expect(await listTickets(kitchen, { station: "bar" })).toEqual([]);
    });

    it("once sent, only a manager can void an item, and the ticket shows it", async () => {
      const burgerLine = (await getTab(waiter, tab)).lines.find((l) => l.product_name === "Burger")!;
      await expect(setLineQty(waiter, burgerLine.id, "3")).rejects.toThrow("already with the kitchen");
      await expect(voidLine(waiter, burgerLine.id)).rejects.toThrow("Only a manager");
      await voidLine(boss, burgerLine.id);
      const k = (await listTickets(kitchen, { station: "kitchen" }))[0]!;
      expect(k.lines.find((l) => l.item_name === "Burger")!.voided).toBe(true);
      expect((await getTab(waiter, tab)).subtotal).toBe("640.00");
    });
  });

  describe("paying", () => {
    it("pays through the till, uses the ingredients, and frees the table", async () => {
      const order = await payTab(waiter, { tabId: tab, sessionId: shift, payments: [{ method: "cash", amount: "704" }] });
      expect(order).toMatchObject({ subtotal: "640.00", tax_total: "64.00", total: "704.00" });
      const paid = await getTab(waiter, tab);
      expect(paid).toMatchObject({ status: "paid", pos_order_id: order.id });
      expect((await listTables(waiter)).find((x) => x.id === t1)!.tab_id).toBeNull();
      // 2 lattes: milk 2 x 0.25, beans 2 x (0.1 recipe + 0.1 extra shot). The voided burger used nothing.
      expect(await onHand(milk)).toBeCloseTo(9.5, 6);
      expect(await onHand(beans)).toBeCloseTo(4.6, 6);
      expect(await onHand(beef)).toBe(5);
      expect(await bal("4000")).toBe("-640.00");
      expect(Number(await bal("5000"))).toBeCloseTo(5 + 8, 2); // 0.5 milk x 10 + 0.4 beans x 20, booked as cost of goods
    });

    it("a paid tab can't be changed or paid again", async () => {
      await expect(addLine(waiter, { tabId: tab, productId: cola })).rejects.toThrow("already paid");
      await expect(payTab(waiter, { tabId: tab, sessionId: shift, payments: [{ method: "cash", amount: "704" }] })).rejects.toThrow("already paid");
    });

    it("pays unsent items by sending them first", async () => {
      const x = (await openTab(waiter, { outletId: hq })).id;
      await addLine(waiter, { tabId: x, productId: cola });
      const order = await payTab(waiter, { tabId: x, sessionId: shift, payments: [{ method: "card", amount: "110" }] });
      expect(order.total).toBe("110.00");
      expect((await listTickets(kitchen, { station: "bar" })).length).toBe(1);
    });

    it("missing ingredients never block payment; the shortfall is recorded", async () => {
      const x = (await openTab(waiter, { outletId: hq, tableId: t2 })).id;
      await addLine(waiter, { tabId: x, productId: burger, qty: "9" });
      const order = await payTab(waiter, { tabId: x, sessionId: shift, payments: [{ method: "cash", amount: "4950" }] });
      expect(order.total).toBe("4950.00");
      const short = (await withTenant(t, (tx) => tx.query("SELECT product_id, qty::text AS qty FROM rest_stock_shortage ORDER BY qty"))).rows;
      expect(short.map((s) => [s.product_id, s.qty])).toEqual(expect.arrayContaining([[beef, "9.000000"], [bun, "9.000000"]]));
      expect(await onHand(beef)).toBe(5);
    });

    it("a shift at another outlet can't pay a tab", async () => {
      const x = (await openTab(waiter, { outletId: hq })).id;
      await addLine(waiter, { tabId: x, productId: cola });
      await expect(payTab(waiter, { tabId: x, sessionId: "00000000-0000-4000-8000-000000000000", payments: [{ method: "cash", amount: "110" }] })).rejects.toThrow();
      await voidTab(waiter, x).catch(() => undefined);
    });
  });
});

describe("closing the day", () => {
  it("the shift counts all tab payments", async () => {
    const closed = await closeSession(waiter, { sessionId: shift, countedCash: "5654" });
    expect(closed.expected_cash).toBe("5654.00"); // 704 + 4950 cash, the 110 was card
    expect(closed.difference).toBe("0.00");
  });
});
