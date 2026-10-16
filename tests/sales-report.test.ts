import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { confirmSalesOrder, saveSalesOrder, salesReport } from "../modules/sales/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, nobody: Ctx, hq: string, a: string, b: string, p1: string, p2: string;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("salesrep");
  await installModules(t, catalogue, ["sales", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Sales Manager", "Inventory Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
  hq = await withTenant(t, rootOutletId);
  a = (await createParty(boss, { name: "Alpha", isCustomer: true })).id;
  b = (await createParty(boss, { name: "Beta", isCustomer: true })).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  p1 = (await createProduct(boss, { sku: "P1", name: "Alpha product", uomId: u.pcs!, kind: "service", salePrice: "100" })).id;
  p2 = (await createProduct(boss, { sku: "P2", name: "Beta product", uomId: u.pcs!, kind: "service", salePrice: "10" })).id;
});
afterAll(closePools);

describe("sales reports", () => {
  it("is empty before any firm order", async () => {
    for (const by of ["month", "salesperson", "product", "customer"] as const) expect(await salesReport(boss, { by })).toEqual([]);
  });

  it("adds up firm orders by customer, product, salesperson and month, and leaves quotes out", async () => {
    const mk = (customer: string, lines: { productId: string; qty: string; unitPrice: string }[]) => saveSalesOrder(boss, { outletId: hq, customerId: customer, lines });
    await confirmSalesOrder(boss, (await mk(a, [{ productId: p1, qty: "3", unitPrice: "100" }, { productId: p2, qty: "5", unitPrice: "10" }])).id);
    await confirmSalesOrder(boss, (await mk(b, [{ productId: p2, qty: "10", unitPrice: "10" }])).id);
    await mk(b, [{ productId: p1, qty: "9", unitPrice: "100" }]); // still a quote

    const byCustomer = await salesReport(boss, { by: "customer" });
    expect(byCustomer.map((r) => [r.label, r.orders, r.net])).toEqual([["Alpha", 1, "350.00"], ["Beta", 1, "100.00"]]);
    const byProduct = await salesReport(boss, { by: "product" });
    expect(byProduct.map((r) => [r.label, r.orders, Number(r.qty), r.net])).toEqual([["Alpha product", 1, 3, "300.00"], ["Beta product", 2, 15, "150.00"]].sort((x, y) => Number(y[3]) - Number(x[3])));
    const bySeller = await salesReport(boss, { by: "salesperson" });
    expect(bySeller).toHaveLength(1);
    expect(bySeller[0]).toMatchObject({ orders: 2, net: "450.00" });
    const byMonth = await salesReport(boss, { by: "month", days: 30 });
    expect(byMonth).toHaveLength(1);
    expect(byMonth[0]!.net).toBe("450.00");
  });

  it("refuses people without access", async () => {
    await expect(salesReport(nobody, { by: "customer" })).rejects.toThrow();
  });
});
