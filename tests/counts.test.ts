import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { applyCount, cancelCount, getCount, listCounts, saveCounts, startCount } from "../modules/inventory/counts";
import { listLocations, receiveStock, stockReport } from "../modules/inventory/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, keeper: Ctx, main: string;
let a: string, b: string, c: string;
const onHand = async (id: string) => Number((await stockReport(boss, { productId: id })).reduce((n, r) => n + Number(r.qty), 0));

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("count");
  await installModules(t, catalogue, ["inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Inventory Manager"].map(id));
  keeper = await newUser(t, "kim");
  await setUserRoles(boss, keeper.userId, [id("Storekeeper")]);
  const unit = (await listUnits(boss)).units[0]!.id;
  [a, b, c] = await Promise.all(["A", "B", "C"].map(async (s) => (await createProduct(boss, { sku: s, name: `Item ${s}`, uomId: unit, cost: "10", salePrice: "20" })).id)) as [string, string, string];
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  await receiveStock(boss, { productId: a, toLocationId: main, qty: "10", unitCost: "10" });
  await receiveStock(boss, { productId: b, toLocationId: main, qty: "5", unitCost: "10" });
});
afterAll(closePools);

describe("stock counts", () => {
  it("snapshots what the books expect, takes counts, and sets stock to what was counted", async () => {
    const s = await startCount(keeper, { locationId: main });
    expect((await getCount(keeper, s.id)).lines.map((l) => [l.sku, l.expected])).toEqual([["A", "10.000000"], ["B", "5.000000"]]);
    const sheet = await getCount(keeper, s.id);
    await saveCounts(keeper, s.id, [{ lineId: sheet.lines[0]!.id, counted: "8" }, { productId: c, counted: "3" }]); // B left uncounted, C found
    await receiveStock(boss, { productId: a, toLocationId: main, qty: "2", unitCost: "10" }); // moves after the sheet was made
    await expect(applyCount(keeper, s.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect(await applyCount(boss, s.id)).toEqual({ adjusted: 2 });
    expect([await onHand(a), await onHand(b), await onHand(c)]).toEqual([8, 5, 3]); // A set to the counted 8 even though 12 were there
    expect((await listCounts(keeper))[0]).toMatchObject({ number: s.number, status: "applied", counted: 2 });
    await expect(applyCount(boss, s.id)).rejects.toThrow(/already closed/);
    await expect(saveCounts(keeper, s.id, [{ productId: a, counted: "1" }])).rejects.toThrow(/closed/);
  });

  it("can be cancelled while open, and rejects bad numbers", async () => {
    const s = await startCount(keeper, { locationId: main });
    await expect(saveCounts(keeper, s.id, [{ productId: a, counted: "abc" }])).rejects.toThrow(/plain numbers/);
    await cancelCount(keeper, s.id);
    await expect(applyCount(boss, s.id)).rejects.toThrow(/already closed/);
  });
});
