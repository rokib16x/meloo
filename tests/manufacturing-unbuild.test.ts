import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { trialBalance } from "../modules/accounting/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { issueStock, listLocations, listMoves, receiveStock, stockReport } from "../modules/inventory/service";
import { confirmOrder, createBom, createOrder, getOrder, produceOrder, unbuildOrder } from "../modules/manufacturing/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, op: Ctx, main: string, flour: string, sugar: string, cake: string, bom: string;
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";
const onHand = async (productId: string) => Number((await stockReport(boss, { productId })).reduce((n, r) => n + Number(r.qty), 0));

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("unbuild");
  await installModules(t, catalogue, ["manufacturing", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Manufacturing Manager", "Inventory Manager", "Products Manager", "Chief Accountant"].map(id));
  op = await newUser(t, "olga");
  await setUserRoles(boss, op.userId, [id("Production Operator")]);
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  flour = (await createProduct(boss, { sku: "FLR", name: "Flour", uomId: u.kg!, cost: "10", salePrice: "15" })).id;
  sugar = (await createProduct(boss, { sku: "SGR", name: "Sugar", uomId: u.kg!, cost: "20", salePrice: "30" })).id;
  cake = (await createProduct(boss, { sku: "CKE", name: "Cake", uomId: u.pcs!, cost: "0", salePrice: "100" })).id;
  await receiveStock(boss, { productId: flour, toLocationId: main, qty: "100", unitCost: "10" });
  await receiveStock(boss, { productId: sugar, toLocationId: main, qty: "50", unitCost: "20" });
  bom = (await createBom(boss, { productId: cake, qtyProduced: "4", lines: [{ productId: flour, qty: "2" }, { productId: sugar, qty: "1" }] })).id;
});
afterAll(closePools);

const made = async (qty: string) => {
  const o = await createOrder(boss, { bomId: bom, qty, locationId: main });
  await confirmOrder(boss, o.id);
  return produceOrder(boss, o.id);
};

describe("unbuilding an order", () => {
  it("takes the finished goods off the shelf and puts the parts back at their cost, in one go", async () => {
    const before = { stock: await bal("1200"), wip: await bal("1210") };
    const o = await made("8"); // uses 4 flour and 2 sugar
    expect(await onHand(cake)).toBe(8);
    expect(await onHand(flour)).toBe(96);
    const un = await unbuildOrder(boss, o.id);
    expect(un.unbuilt_at).not.toBeNull();
    expect(un.state).toBe("done");
    expect(await onHand(cake)).toBe(0);
    expect(await onHand(flour)).toBe(100);
    expect(await onHand(sugar)).toBe(50);
    for (const p of [cake, flour, sugar]) expect((await listMoves(boss, { productId: p })).some((m) => m.reverses_move_id)).toBe(true);
    // The books are back where they started: parts and goods at the same cost both ways.
    expect(await bal("1210")).toBe(before.wip);
    expect(Number(await bal("1200")) - Number(before.stock)).toBeCloseTo(0, 2);
    expect((await getOrder(boss, o.id)).unbuilt_at).not.toBeNull();
  });

  it("can only be done once, and only for a made order", async () => {
    const o = (await (async () => { const x = await made("4"); return x; })());
    await unbuildOrder(boss, o.id);
    await expect(unbuildOrder(boss, o.id)).rejects.toThrow("already unbuilt");
    const draft = await createOrder(boss, { bomId: bom, qty: "4", locationId: main });
    await expect(unbuildOrder(boss, draft.id)).rejects.toThrow("Only a made order");
  });

  it("changes nothing when the finished goods are gone, and says what is missing", async () => {
    const o = await made("4");
    await issueStock(boss, { productId: cake, fromLocationId: main, qty: "3" }); // 3 of the 4 cakes are sold
    const before = [await onHand(cake), await onHand(flour), await onHand(sugar)];
    await expect(unbuildOrder(boss, o.id)).rejects.toThrow();
    expect([await onHand(cake), await onHand(flour), await onHand(sugar)]).toEqual(before);
    expect((await getOrder(boss, o.id)).unbuilt_at).toBeNull();
  });

  it("is for managers who may produce and reverse stock", async () => {
    const o = await made("4");
    await expect(unbuildOrder(op, o.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
