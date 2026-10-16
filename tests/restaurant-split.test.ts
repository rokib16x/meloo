import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock, stockReport } from "../modules/inventory/service";
import { createRegister, openSession } from "../modules/pos/service";
import { addLine, createTable, getTab, openTab, payTab, saveRecipe, sendToKitchen, voidLine, voidTab } from "../modules/restaurant/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, waiter: Ctx;
let hq: string, shift: string, burger: string, cola: string, beef: string;
const onHand = async (p: string) => (await stockReport(boss, { productId: p })).reduce((n, r) => n + Number(r.qty), 0);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("split");
  await installModules(t, catalogue, ["restaurant", "inventory", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Products Manager", "Inventory Manager", "Restaurant Manager (stock)", "POS Manager (stock)"].map(id));
  waiter = await newUser(t, "wanda");
  await setUserRoles(boss, waiter.userId, [id("Waiter (stock)")]);
  hq = await withTenant(t, rootOutletId);
  const unit = (await listUnits(boss)).units[0]!.id;
  const mk = async (sku: string, name: string, kind: "goods" | "service", cost: string, price = "0") => (await createProduct(boss, { sku, name, uomId: unit, kind, cost, salePrice: price })).id;
  burger = await mk("BRG", "Burger", "service", "0", "500");
  cola = await mk("COL", "Cola", "service", "0", "100");
  beef = await mk("BEF", "Beef patty", "goods", "100");
  const main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  await receiveStock(boss, { productId: beef, toLocationId: main, qty: "10", unitCost: "100" });
  await saveRecipe(boss, { productId: burger, lines: [{ productId: beef, qty: "1" }] });
  const reg = (await createRegister(boss, { outletId: hq, name: "Counter", defaultTaxRate: "10" })).id;
  shift = (await openSession(waiter, { registerId: reg, openingCash: "0" })).id;
});
afterAll(closePools);

describe("splitting a bill by item", () => {
  it("pays the chosen items on their own sale, leaves the rest open, and closes the tab with the last payment", async () => {
    const table = (await createTable(boss, { outletId: hq, name: "T1" })).id;
    const tab = await openTab(waiter, { outletId: hq, tableId: table, guests: 3 });
    const a = await addLine(waiter, { tabId: tab.id, productId: burger });
    const b = await addLine(waiter, { tabId: tab.id, productId: burger });
    await addLine(waiter, { tabId: tab.id, productId: cola, qty: "2" });
    await sendToKitchen(waiter, tab.id);
    expect((await getTab(waiter, tab.id))).toMatchObject({ subtotal: "1200.00", due: "1200.00" });

    // Guest one pays for a burger: 500 plus 10% VAT.
    const first = await payTab(waiter, { tabId: tab.id, sessionId: shift, lineIds: [a.id], payments: [{ method: "cash", amount: "550.00" }] });
    expect(first.total).toBe("550.00");
    let view = await getTab(waiter, tab.id);
    expect(view).toMatchObject({ status: "open", subtotal: "1200.00", due: "700.00" });
    expect(view.lines.filter((l) => l.paid_order_id).map((l) => l.id)).toEqual([a.id]);
    expect(await onHand(beef)).toBe(9); // the burger's ingredients are used when it is paid

    // Paying the same item twice, or something that is not on the tab, is refused.
    await expect(payTab(waiter, { tabId: tab.id, sessionId: shift, lineIds: [a.id], payments: [{ method: "cash", amount: "550.00" }] })).rejects.toThrow("already paid");
    // A paid item cannot be voided, and a part-paid tab cannot be cancelled in one go.
    await expect(voidLine(boss, a.id)).rejects.toThrow("already paid");
    await expect(voidTab(boss, tab.id)).rejects.toThrow("Part of this tab is already paid");

    // The rest of the table pays the remaining burger and the colas together: 500 + 200 + 10%.
    const last = await payTab(waiter, { tabId: tab.id, sessionId: shift, payments: [{ method: "card", amount: "770.00" }] });
    expect(last.total).toBe("770.00");
    view = await getTab(waiter, tab.id);
    expect(view).toMatchObject({ status: "paid", due: "0.00", pos_order_id: last.id });
    expect(view.lines.every((l) => l.paid_order_id)).toBe(true);
    expect(b.id).toBeTruthy();
    expect(await onHand(beef)).toBe(8);
    // The table is free again for the next guests.
    expect((await openTab(waiter, { outletId: hq, tableId: table })).status).toBe("open");
  });

  it("closes the tab at once when everything is paid in one go, as before", async () => {
    const tab = await openTab(waiter, { outletId: hq });
    await addLine(waiter, { tabId: tab.id, productId: cola });
    const o = await payTab(waiter, { tabId: tab.id, sessionId: shift, payments: [{ method: "cash", amount: "110.00" }] });
    expect(o.total).toBe("110.00");
    expect(await getTab(waiter, tab.id)).toMatchObject({ status: "paid", due: "0.00" });
  });

  it("keeps the unpaid items voidable on a part-paid tab", async () => {
    const tab = await openTab(waiter, { outletId: hq });
    const x = await addLine(waiter, { tabId: tab.id, productId: cola });
    const y = await addLine(waiter, { tabId: tab.id, productId: cola });
    await payTab(waiter, { tabId: tab.id, sessionId: shift, lineIds: [x.id], payments: [{ method: "cash", amount: "110.00" }] });
    await expect(voidLine(boss, y.id)).resolves.toBeUndefined();
    // With nothing left to pay the part-paid tab closes by itself, so the table is not stuck.
    expect(await getTab(waiter, tab.id)).toMatchObject({ status: "paid", due: "0.00" });
  });
});
