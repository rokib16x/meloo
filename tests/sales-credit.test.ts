import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postInvoice } from "../modules/billing/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { checkCreditTx, creditOverview, creditStatus, getCreditSettings, setCreditLimit, setCreditSettings } from "../modules/sales/credit";
import { confirmSalesOrder, orderMargin, saveSalesOrder } from "../modules/sales/service";
import { setSalesTarget, targetProgress } from "../modules/sales/targets";
import { invoiceSalesOrder } from "../modules/sales_billing/service";
import { timeline } from "../src/platform/records/chatter";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, rep: Ctx, rep2: Ctx, hq: string, star: string, barn: string, svc: string, widget: string;
const quote = (c: Ctx, customer: string, qty: string, price: string, product = svc) => saveSalesOrder(c, { outletId: hq, customerId: customer, lines: [{ productId: product, qty, unitPrice: price }] });

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("credit");
  await installModules(t, catalogue, ["sales", "billing", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Sales Manager", "Billing Manager", "Chief Accountant", "Inventory Manager"].map(id));
  rep = await newUser(t, "rep");
  rep2 = await newUser(t, "rep2");
  await setUserRoles(boss, rep.userId, [id("Salesperson")]);
  await setUserRoles(boss, rep2.userId, [id("Salesperson")]);
  hq = await withTenant(t, rootOutletId);
  star = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  barn = (await createParty(boss, { name: "Burger Barn", isCustomer: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  svc = (await createProduct(boss, { sku: "CONS", name: "Consulting", uomId: u.pcs!, kind: "service", salePrice: "1000" })).id;
  widget = (await createProduct(boss, { sku: "WID", name: "Widget", uomId: u.pcs!, kind: "service", cost: "60", salePrice: "100" })).id;
});
afterAll(closePools);

describe("credit limit", () => {
  it("blocks an order that would take a customer over their limit, counting what is already ordered", async () => {
    await setCreditLimit(boss, { customerId: star, limit: "5000" });
    await confirmSalesOrder(boss, (await quote(boss, star, "3", "1000")).id);
    expect(await creditStatus(boss, star)).toMatchObject({ limit: "5000.00", orders: "3000.00", receivables: "0.00", exposure: "3000.00", available: "2000.00", mode: "block" });
    const big = await quote(boss, star, "3", "1000");
    await expect(confirmSalesOrder(boss, big.id)).rejects.toThrow(/credit limit of 5000/);
    const ok = await quote(boss, star, "2", "1000");
    await confirmSalesOrder(boss, ok.id); // exactly at the limit
    expect((await creditStatus(boss, star)).available).toBe("0.00");
  });

  it("lets it through with a note when the mode is warn, and uses the company default for others", async () => {
    await setCreditSettings(boss, { defaultLimit: "1500", mode: "warn" });
    expect(await getCreditSettings(boss)).toEqual({ defaultLimit: "1500.00", mode: "warn" });
    const o = await quote(boss, barn, "2", "1000");
    const done = await confirmSalesOrder(boss, o.id);
    expect(done.status).not.toBe("draft");
    const notes = (await timeline(boss, catalogue, "sales.order", o.id)).filter((x) => x.kind === "note");
    expect(notes[0]!.text).toMatch(/Over the credit limit/);
    await setCreditLimit(boss, { customerId: barn, limit: "100", mode: "block" });
    await expect(confirmSalesOrder(boss, (await quote(boss, barn, "1", "500")).id)).rejects.toThrow(/credit limit/);
  });

  it("counts unpaid invoices and stops counting what is invoiced and paid", async () => {
    const cust = (await createParty(boss, { name: "Invoice Co", isCustomer: true })).id;
    await setCreditLimit(boss, { customerId: cust, limit: "10000" });
    const o = await confirmSalesOrder(boss, (await quote(boss, cust, "4", "1000")).id);
    expect(await creditStatus(boss, cust)).toMatchObject({ orders: "4000.00", receivables: "0.00" });
    const inv = await invoiceSalesOrder(boss, o.id);
    await postInvoice(boss, inv.id);
    expect(await creditStatus(boss, cust)).toMatchObject({ orders: "0.00", receivables: "4000.00", exposure: "4000.00" });
  });

  it("is a manager's call, and only customers can have a limit", async () => {
    await expect(setCreditLimit(rep, { customerId: star, limit: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(creditOverview(rep)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setCreditLimit(boss, { customerId: star, limit: "abc" })).rejects.toBeInstanceOf(UserError);
    const sup = (await createParty(boss, { name: "Only Supplier", isSupplier: true })).id;
    await expect(setCreditLimit(boss, { customerId: sup, limit: "10" })).rejects.toThrow(/customer/);
    const view = await creditOverview(boss);
    expect(view.map((x) => x.customer_name)).toContain("Star Kebab");
    await setCreditLimit(boss, { customerId: star, limit: "" });
    expect((await creditStatus(boss, star)).limit).toBe("1500.00");
  });

  it("checks directly too: no limit means no check", async () => {
    const nobody = (await createParty(boss, { name: "Unlimited", isCustomer: true })).id;
    await setCreditSettings(boss, { defaultLimit: null, mode: "block" });
    expect(await withTenant(boss.tenantId, (tx) => checkCreditTx(tx, nobody, "999999999"))).toBeNull();
  });
});

describe("margins", () => {
  it("compare what was sold with what it cost when the order was confirmed, for people who may see costs", async () => {
    const o = await confirmSalesOrder(boss, (await quote(boss, star, "10", "100", widget)).id);
    expect(await orderMargin(boss, o.id)).toEqual({ cost: "600.00", revenue: "1000.00", margin: "400.00", marginPct: "40.0" });
    await withTenant(boss.tenantId, (tx) => tx.query("UPDATE product SET cost = 90 WHERE sku = 'WID'"));
    expect((await orderMargin(boss, o.id))!.cost).toBe("600.00"); // frozen at confirmation
    const mine = await confirmSalesOrder(rep, (await quote(rep, star, "1", "100", widget)).id);
    expect(await orderMargin(rep, mine.id)).toBeNull();
  });
});

describe("targets", () => {
  it("track each person's confirmed sales against their monthly target", async () => {
    const month = new Date().toISOString().slice(0, 7);
    await setSalesTarget(boss, { userId: rep.userId, month, amount: "1000" });
    await setSalesTarget(boss, { userId: rep2.userId, month, amount: "500" });
    await setCreditSettings(boss, { defaultLimit: null, mode: "block" });
    await confirmSalesOrder(rep, (await quote(rep, barn, "1", "250", svc)).id).catch(() => undefined);
    const rows = await targetProgress(boss, month);
    const r1 = rows.find((x) => x.user_id === rep.userId)!;
    expect(r1.target).toBe("1000.00");
    expect(Number(r1.achieved)).toBeGreaterThanOrEqual(100);
    expect(r1.percent).not.toBeNull();
    expect(rows.find((x) => x.user_id === rep2.userId)).toMatchObject({ target: "500.00", achieved: "0.00", percent: "0.0", remaining: "500.00" });
    expect((await targetProgress(rep, month)).map((x) => x.user_id)).toEqual([rep.userId]);
    await expect(setSalesTarget(rep, { userId: rep.userId, month, amount: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    await setSalesTarget(boss, { userId: rep2.userId, month, amount: "" });
    expect((await targetProgress(boss, month)).some((x) => x.user_id === rep2.userId)).toBe(false);
    await expect(setSalesTarget(boss, { userId: rep.userId, month: "soon", amount: "1" })).rejects.toBeInstanceOf(UserError);
  });
});
