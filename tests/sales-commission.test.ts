import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { commissionReport, deleteCommissionPlan, listCommissionPlans, saveCommissionPlan } from "../modules/sales/commission";
import { confirmSalesOrder, saveSalesOrder } from "../modules/sales/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, rep: Ctx, rep2: Ctx, hq: string, cust: string, svc: string;
const month = new Date().toISOString().slice(0, 7);
const sell = async (c: Ctx, qty: string, price: string, confirm = true) => {
  const o = await saveSalesOrder(c, { outletId: hq, customerId: cust, lines: [{ productId: svc, qty, unitPrice: price }] });
  if (confirm) await confirmSalesOrder(c, o.id);
};

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("commission");
  await installModules(t, catalogue, ["sales", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Sales Manager"].map(id));
  rep = await newUser(t, "rep");
  rep2 = await newUser(t, "rep2");
  await setUserRoles(boss, rep.userId, [id("Salesperson")]);
  await setUserRoles(boss, rep2.userId, [id("Salesperson")]);
  hq = await withTenant(t, rootOutletId);
  cust = (await createParty(boss, { name: "Star Kebab", isCustomer: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  svc = (await createProduct(boss, { sku: "CONS", name: "Consulting", uomId: u.pcs!, kind: "service", salePrice: "1000" })).id;
});
afterAll(closePools);

describe("commission plans", () => {
  it("pay a percentage of each person's confirmed net sales for the month, and quotes earn nothing", async () => {
    const plan = await saveCommissionPlan(boss, { name: "Standard 2.5%", rate: "2.5", basis: "ordered", memberIds: [rep.userId, rep2.userId] });
    await sell(rep, "2", "1000");        // 2000
    await sell(rep, "1", "500");         // 500
    await sell(rep, "4", "1000", false); // still a quote
    await sell(rep2, "10", "100");       // 1000
    const r = await commissionReport(boss, month);
    expect(r.rows.map((x) => [x.plan_name, x.orders, x.net, x.commission])).toEqual([["Standard 2.5%", 2, "2500.00", "62.50"], ["Standard 2.5%", 1, "1000.00", "25.00"]]);
    expect(r.total).toBe("87.50");
    expect((await listCommissionPlans(boss))[0]).toMatchObject({ id: plan, rate: "2.500", basis: "ordered" });
    expect((await listCommissionPlans(boss))[0]!.members).toHaveLength(2);
  });

  it("show a salesperson only their own line, and a different month nothing", async () => {
    const mine = await commissionReport(rep2, month);
    expect(mine.rows).toHaveLength(1);
    expect(mine.rows[0]).toMatchObject({ user_id: rep2.userId, commission: "25.00" });
    expect((await commissionReport(boss, "2020-01")).rows.every((x) => x.orders === 0 && x.commission === "0.00")).toBe(true);
  });

  it("can wait for delivery (service-only orders count as delivered at once), and a person moves to the new plan when put on it", async () => {
    await saveCommissionPlan(boss, { name: "On delivery 5%", rate: "5", basis: "delivered", memberIds: [rep.userId] });
    const r = await commissionReport(boss, month);
    expect(r.rows.find((x) => x.user_id === rep.userId)).toMatchObject({ plan_name: "On delivery 5%", orders: 2, net: "2500.00", commission: "125.00" });
    expect(r.rows.find((x) => x.user_id === rep2.userId)!.plan_name).toBe("Standard 2.5%");
  });

  it("refuse bad rates, duplicate names and people who may not manage plans", async () => {
    await expect(saveCommissionPlan(boss, { name: "x", rate: "0", basis: "ordered" })).rejects.toThrow(/above 0/);
    await expect(saveCommissionPlan(boss, { name: "x", rate: "abc", basis: "ordered" })).rejects.toThrow(/percentage/);
    await expect(saveCommissionPlan(boss, { name: "Standard 2.5%", rate: "1", basis: "ordered" })).rejects.toThrow(/already exists/);
    await expect(saveCommissionPlan(rep, { name: "Mine", rate: "10", basis: "ordered" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteCommissionPlan(rep, "00000000-0000-4000-8000-000000000000")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(commissionReport(boss, "last month")).rejects.toThrow(/Choose a month/);
    const [first] = await listCommissionPlans(boss);
    await deleteCommissionPlan(boss, first!.id);
    expect(await listCommissionPlans(boss)).toHaveLength(1);
  });
});
