import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock, stockReport, stockValuation } from "../modules/inventory/service";
import { listByProducts, saveByProducts } from "../modules/manufacturing/routing";
import { confirmOrder, createBom, createOrder, getOrder, produceOrder } from "../modules/manufacturing/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, op: Ctx, main: string, flour: string, cake: string, crumbs: string, jam: string, bom: string;
const onHand = async (p: string) => Number((await stockReport(boss, { productId: p })).reduce((n, r) => n + Number(r.qty), 0));

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("byprod");
  await installModules(t, catalogue, ["manufacturing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Manufacturing Manager", "Inventory Manager", "Products Manager"].map(id));
  op = await newUser(t, "olga");
  await setUserRoles(boss, op.userId, [id("Production Operator")]);
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  flour = (await createProduct(boss, { sku: "FLR", name: "Flour", uomId: u.kg!, cost: "10" })).id;
  cake = (await createProduct(boss, { sku: "CKE", name: "Cake", uomId: u.pcs!, cost: "0" })).id;
  crumbs = (await createProduct(boss, { sku: "CRB", name: "Crumbs", uomId: u.kg!, cost: "0" })).id;
  jam = (await createProduct(boss, { sku: "JAM", name: "Jam", uomId: u.pcs!, cost: "0", tracking: "lot_expiry" })).id;
  await receiveStock(boss, { productId: flour, toLocationId: main, qty: "100", unitCost: "10" });
  bom = (await createBom(boss, { productId: cake, qtyProduced: "4", lines: [{ productId: flour, qty: "2" }] })).id;
});
afterAll(closePools);

describe("by-products", () => {
  it("are listed on a bill and refused when they make no sense", async () => {
    await expect(saveByProducts(boss, bom, [{ productId: cake, qty: "1" }])).rejects.toThrow(/own by-product/);
    await expect(saveByProducts(boss, bom, [{ productId: jam, qty: "1" }])).rejects.toThrow(/tracked by batch/);
    await expect(saveByProducts(boss, bom, [{ productId: crumbs, qty: "1", costSharePct: "100" }])).rejects.toThrow(/leave part of the cost/);
    await expect(saveByProducts(boss, bom, [{ productId: crumbs, qty: "1" }, { productId: crumbs, qty: "2" }])).rejects.toThrow(/only once/);
    await expect(saveByProducts(boss, bom, [{ productId: crumbs, qty: "0" }])).rejects.toThrow(/more than zero/);
    await expect(saveByProducts(op, bom, [])).rejects.toBeInstanceOf(ForbiddenError);
    const rows = await saveByProducts(boss, bom, [{ productId: crumbs, qty: "1", costSharePct: "10" }]);
    expect(rows.map((r) => [r.product_name, r.qty, r.cost_share_pct])).toEqual([["Crumbs", "1.000000", "10.00"]]);
    expect(await listByProducts(op, bom)).toHaveLength(1);
  });

  it("are made when the order is, scaled to the quantity, sharing the parts' cost with the main product", async () => {
    const o = await createOrder(boss, { bomId: bom, qty: "8", locationId: main });
    await confirmOrder(boss, o.id);
    await produceOrder(boss, o.id);
    // 8 cakes = 2 batches = 4 kg flour at 10 = 40.00; 10% (4.00) to the 2 kg of crumbs, 90% (36.00) to the cakes.
    expect(await onHand(cake)).toBe(8);
    expect(await onHand(crumbs)).toBe(2);
    expect(await onHand(flour)).toBe(96);
    const val = Object.fromEntries((await stockValuation(boss)).map((v) => [v.name, v.value]));
    expect(val.Cake).toBe("36.0000");
    expect(val.Crumbs).toBe("4.0000");
    expect((await getOrder(boss, o.id)).total_cost).toBe("40.00");
  });

  it("change nothing for a bill without by-products", async () => {
    const plain = (await createBom(boss, { productId: cake, qtyProduced: "1", lines: [{ productId: flour, qty: "1" }] })).id;
    const o = await createOrder(boss, { bomId: plain, qty: "2", locationId: main });
    await confirmOrder(boss, o.id);
    await produceOrder(boss, o.id);
    expect(await onHand(crumbs)).toBe(2);
    expect(await onHand(cake)).toBe(10);
  });
});
