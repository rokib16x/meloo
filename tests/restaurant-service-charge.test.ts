import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createRegister, openSession } from "../modules/pos/service";
import { addLine, createTable, getServiceCharge, openTab, payTab, saveServiceCharge, sendToKitchen } from "../modules/restaurant/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { UserError } from "../src/platform/errors";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, waiter: Ctx, hq: string, shift: string, burger: string, cola: string, charge: string, goods: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("svc");
  await installModules(t, catalogue, ["restaurant", "inventory", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Chief Accountant", "Products Manager", "Inventory Manager", "Restaurant Manager (stock)", "POS Manager (stock)"].map(id));
  waiter = await newUser(t, "wanda");
  await setUserRoles(boss, waiter.userId, [id("Waiter (stock)")]);
  hq = await withTenant(t, rootOutletId);
  const unit = (await listUnits(boss)).units[0]!.id;
  const mk = async (sku: string, name: string, kind: "goods" | "service", price: string) => (await createProduct(boss, { sku, name, uomId: unit, kind, cost: "0", salePrice: price })).id;
  burger = await mk("BRG", "Burger", "service", "500");
  cola = await mk("COL", "Cola", "service", "100");
  charge = await mk("SVC", "Service charge", "service", "0");
  goods = await mk("BOX", "Box", "goods", "10");
  await createTable(boss, { outletId: hq, name: "T1" });
  const reg = (await createRegister(boss, { outletId: hq, name: "Counter", defaultTaxRate: "10" })).id;
  shift = (await openSession(waiter, { registerId: reg, openingCash: "0" })).id;
});
afterAll(closePools);

describe("service charge", () => {
  it("is off until a manager sets a share and the service product it is booked to", async () => {
    expect(await getServiceCharge(waiter)).toEqual({ pct: "0", product_id: null, product_name: null });
    await expect(saveServiceCharge(waiter, { pct: "10", productId: charge })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveServiceCharge(boss, { pct: "10" })).rejects.toThrow("Choose the service product");
    await expect(saveServiceCharge(boss, { pct: "10", productId: goods })).rejects.toThrow("Service product");
    await expect(saveServiceCharge(boss, { pct: "150", productId: charge })).rejects.toBeInstanceOf(UserError);
    await expect(saveServiceCharge(boss, { pct: "ten", productId: charge })).rejects.toBeInstanceOf(UserError);
  });

  it("without it a bill is paid as before", async () => {
    const tab = await openTab(waiter, { outletId: hq });
    await addLine(waiter, { tabId: tab.id, productId: burger });
    const o = await payTab(waiter, { tabId: tab.id, sessionId: shift, payments: [{ method: "cash", amount: "550.00" }] });
    expect(o.total).toBe("550.00");
    expect(o.lines.map((l) => l.product_name)).toEqual(["Burger"]);
  });

  it("adds a line for the share of the bill, taxed like the rest", async () => {
    await saveServiceCharge(boss, { pct: "10", productId: charge });
    expect(await getServiceCharge(waiter)).toMatchObject({ pct: "10.00", product_name: "Service charge" });
    const tab = await openTab(waiter, { outletId: hq });
    await addLine(waiter, { tabId: tab.id, productId: burger });
    await addLine(waiter, { tabId: tab.id, productId: cola });
    await sendToKitchen(waiter, tab.id);
    // 600 + 10% = 660, VAT 10% on both lines = 60 + 6, total 726.
    await expect(payTab(waiter, { tabId: tab.id, sessionId: shift, payments: [{ method: "card", amount: "660.00" }] })).rejects.toThrow("short by");
    const o = await payTab(waiter, { tabId: tab.id, sessionId: shift, payments: [{ method: "card", amount: "726.00" }] });
    expect(o).toMatchObject({ subtotal: "660.00", tax_total: "66.00", total: "726.00" });
    expect(o.lines.map((l) => [l.product_name, l.line_subtotal])).toEqual([["Burger", "500.00"], ["Cola", "100.00"], ["Service charge", "60.00"]]);
    expect(o.lines.at(-1)!.description).toBe("Service charge 10%");
  });

  it("is worked out on what is paid now when a bill is split", async () => {
    const tab = await openTab(waiter, { outletId: hq });
    const a = await addLine(waiter, { tabId: tab.id, productId: burger });
    await addLine(waiter, { tabId: tab.id, productId: cola });
    await sendToKitchen(waiter, tab.id);
    const first = await payTab(waiter, { tabId: tab.id, sessionId: shift, lineIds: [a.id], payments: [{ method: "cash", amount: "605.00" }] }); // 500 + 50 + 55
    expect(first.total).toBe("605.00");
    const second = await payTab(waiter, { tabId: tab.id, sessionId: shift, payments: [{ method: "cash", amount: "121.00" }] }); // 100 + 10 + 11
    expect(second.total).toBe("121.00");
  });

  it("can be switched off again with zero", async () => {
    await saveServiceCharge(boss, { pct: "0" });
    const tab = await openTab(waiter, { outletId: hq });
    await addLine(waiter, { tabId: tab.id, productId: cola });
    expect((await payTab(waiter, { tabId: tab.id, sessionId: shift, payments: [{ method: "cash", amount: "110.00" }] })).total).toBe("110.00");
  });
});
