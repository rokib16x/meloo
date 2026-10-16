import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { lotsOverview } from "../modules/inventory/service";
import { listAllReceipts, receiptSummary } from "../modules/purchase_stock/service";
import { deliverySummary, listAllDeliveries } from "../modules/sales_stock/service";
import { APP_NAV } from "../src/app/ui/nav";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";
import type { Ctx } from "../src/platform/security/authorize";

let owner: Ctx;
let nobody: Ctx;
beforeAll(async () => {
  await freshDb();
  const t = await newTenant("invscreens");
  await installModules(t, catalogue, ["purchase_stock", "sales_stock"]);
  owner = await newUser(t, "owner", "Owner");
  const roles = await listRoles(owner);
  await setUserRoles(owner, owner.userId, ["Owner", "Purchasing Manager", "Sales Manager", "Inventory Manager"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
});
afterAll(closePools);

describe("inventory overview and lists", () => {
  it("returns empty lists and zero counts for a new company", async () => {
    expect(await listAllReceipts(owner)).toEqual([]);
    expect(await listAllDeliveries(owner)).toEqual([]);
    expect(await lotsOverview(owner)).toEqual([]);
    expect(await receiptSummary(owner)).toEqual({ toReceive: 0, late: 0, waitingOrders: 0, doneThisMonth: 0 });
    expect(await deliverySummary(owner)).toEqual({ toDeliver: 0, waitingOrders: 0, doneThisMonth: 0 });
  });

  it("refuses people without access", async () => {
    await expect(listAllReceipts(nobody)).rejects.toThrow();
    await expect(listAllDeliveries(nobody)).rejects.toThrow();
    await expect(lotsOverview(nobody)).rejects.toThrow();
  });

  it("builds the flat section list from the menus", () => {
    const nav = APP_NAV["/inventory"]!;
    expect(nav.menus?.map((m) => m.label)).toEqual(["Overview", "Operations", "Products", "Reporting", "Configuration"]);
    expect(nav.sections.map((s) => s.href)).toContain("/inventory/receipts");
    expect(new Set(nav.sections.map((s) => s.href)).size).toBe(nav.sections.length);
  });
});
