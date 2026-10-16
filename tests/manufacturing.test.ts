import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { trialBalance } from "../modules/accounting/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, listMoves, receiveStock, stockReport, stockValuation } from "../modules/inventory/service";
import {
  cancelOrder, confirmOrder, createBom, createOrder, deleteBom, deleteOrder, getBom, listBoms, listOrders, orderNeeds, produceOrder, setBomActive, updateBom, updateOrder,
} from "../modules/manufacturing/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, op: Ctx, reader: Ctx;
let main: string, flour: string, sugar: string, cake: string, jam: string, bom: string;
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";
const onHand = async (productId: string) => Number((await stockReport(boss, { productId })).reduce((n, r) => n + Number(r.qty), 0));

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("mrp");
  await installModules(t, catalogue, ["manufacturing", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Manufacturing Manager", "Inventory Manager", "Products Manager", "Chief Accountant"].map(id));
  op = await newUser(t, "olga");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, op.userId, [id("Production Operator")]);
  await setUserRoles(boss, reader.userId, [id("Manufacturing Reader")]);
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  flour = (await createProduct(boss, { sku: "FLR", name: "Flour", uomId: u.kg!, cost: "10", salePrice: "15" })).id;
  sugar = (await createProduct(boss, { sku: "SGR", name: "Sugar", uomId: u.kg!, cost: "20", salePrice: "30" })).id;
  cake = (await createProduct(boss, { sku: "CKE", name: "Cake", uomId: u.pcs!, cost: "0", salePrice: "100" })).id;
  jam = (await createProduct(boss, { sku: "JAM", name: "Jam jar", uomId: u.pcs!, cost: "0", salePrice: "80", tracking: "lot_expiry" })).id;
  await receiveStock(boss, { productId: flour, toLocationId: main, qty: "100", unitCost: "10" });
  await receiveStock(boss, { productId: sugar, toLocationId: main, qty: "50", unitCost: "20" });
});
afterAll(closePools);

describe("bills of materials", () => {
  it("say what goes into a product and what that costs, for those who may see costs", async () => {
    const b = await createBom(boss, { productId: cake, qtyProduced: "4", lines: [{ productId: flour, qty: "2" }, { productId: sugar, qty: "1" }] });
    bom = b.id;
    expect(b).toMatchObject({ number: "BOM-00001", name: "Cake", qty_produced: "4.000000" });
    const v = await getBom(boss, bom);
    expect(v.cost).toBe("10.0000"); // (2 x 10 + 1 x 20) / 4
    expect(v.lines_detail.map((l) => [l.sku, l.qty, l.line_cost])).toEqual([["FLR", "2.000000", "20.00"], ["SGR", "1.000000", "20.00"]]);
    const asOperator = await getBom(op, bom);
    expect(asOperator.cost).toBeNull();
    expect(asOperator.lines_detail[0]!.unit_cost).toBeNull();
  });

  it("refuse a product that is its own part, a part twice, a service, or no parts", async () => {
    await expect(createBom(boss, { productId: cake, lines: [{ productId: cake, qty: "1" }] })).rejects.toThrow("own parts");
    await expect(createBom(boss, { productId: cake, lines: [{ productId: flour, qty: "1" }, { productId: flour, qty: "2" }] })).rejects.toThrow("twice");
    await expect(createBom(boss, { productId: cake, lines: [] })).rejects.toBeInstanceOf(UserError);
    await expect(createBom(op, { productId: cake, lines: [{ productId: flour, qty: "1" }] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createBom(boss, { productId: cake, lines: [{ productId: flour, qty: "0" }] })).rejects.toBeInstanceOf(UserError);
  });

  it("can be changed, and switched off", async () => {
    await updateBom(boss, bom, { note: "Sponge cake" });
    expect((await listBoms(op, { q: "cake" })).rows[0]!.note).toBe("Sponge cake");
    const off = await setBomActive(boss, bom, false);
    expect(off.is_active).toBe(false);
    expect((await listBoms(boss)).total).toBe(0);
    await setBomActive(boss, bom, true);
  });
});

describe("manufacturing orders", () => {
  let mo: string;
  it("work out the parts needed against what is on the shelf", async () => {
    const o = await createOrder(op, { bomId: bom, qty: "8", locationId: main, note: "For Friday" });
    mo = o.id;
    expect(o).toMatchObject({ number: "MO-00001", state: "draft", product_id: cake });
    expect((await orderNeeds(op, mo)).map((n) => [n.sku, n.qty_needed, n.on_hand, n.short])).toEqual([["FLR", "4.000000", "100.000000", "0"], ["SGR", "2.000000", "50.000000", "0"]]);
    await expect(createOrder(reader, { bomId: bom, qty: "1", locationId: main })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createOrder(op, { bomId: bom, qty: "0", locationId: main })).rejects.toBeInstanceOf(UserError);
  });

  it("are confirmed, which fixes the parts list; then made", async () => {
    const c = await confirmOrder(op, mo);
    expect(c.state).toBe("confirmed");
    await updateBom(boss, bom, { lines: [{ productId: flour, qty: "9" }] }); // a later change does not touch a confirmed order
    expect((await orderNeeds(op, mo)).map((n) => n.qty_needed)).toEqual(["4.000000", "2.000000"]);
    await updateBom(boss, bom, { lines: [{ productId: flour, qty: "2" }, { productId: sugar, qty: "1" }] });
    await expect(updateOrder(op, mo, { qty: "9" })).rejects.toThrow("fixed");
    await expect(produceOrder(reader, mo)).rejects.toBeInstanceOf(ForbiddenError);
    const before = { stock: await bal("1200"), wip: await bal("1210") };
    const done = await produceOrder(op, mo);
    expect(done).toMatchObject({ state: "done", total_cost: null }); // the operator may not see costs
    expect((await listOrders(boss, { states: ["done"] })).rows[0]!.total_cost).toBe("80.00");
    expect(await onHand(flour)).toBe(96);
    expect(await onHand(sugar)).toBe(48);
    expect(await onHand(cake)).toBe(8);
    const val = (await stockValuation(boss)).find((v) => v.product_id === cake)!;
    expect(val).toMatchObject({ qty: "8.000000", value: "80.0000" });
    expect(Number((await stockValuation(boss)).find((v) => v.product_id === flour)!.value)).toBe(960);
    // The books: parts left stock into work in progress and the cakes came back out of it, at the same value.
    expect(await bal("1210")).toBe(before.wip);
    expect(Number(await bal("1200")) - Number(before.stock)).toBeCloseTo(0, 2);
    const moves = (await listMoves(boss, { limit: 20 })).filter((m) => m.ref_type === "mrp_order");
    expect(moves).toHaveLength(3);
    await expect(produceOrder(op, mo)).rejects.toThrow("confirmed order");
    await expect(cancelOrder(op, mo)).rejects.toThrow("already made");
  });

  it("refuse to be made without every part on the shelf, and name what is short", async () => {
    const big = await createOrder(op, { bomId: bom, qty: "400", locationId: main });
    await confirmOrder(op, big.id);
    await expect(produceOrder(op, big.id)).rejects.toThrow(/Flour \(\d+\.\d+ short\)/);
    expect(await onHand(flour)).toBe(96); // nothing moved
    await cancelOrder(op, big.id);
    await expect(confirmOrder(op, big.id)).rejects.toThrow("Only a draft");
    await expect(deleteOrder(op, big.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteOrder(boss, big.id);
  });

  it("need a batch number for a product tracked by batch, and carry it onto the stock", async () => {
    const jb = await createBom(boss, { productId: jam, qtyProduced: "10", lines: [{ productId: sugar, qty: "5" }] });
    const o = await createOrder(op, { bomId: jb.id, qty: "20", locationId: main });
    await confirmOrder(op, o.id);
    await expect(produceOrder(op, o.id)).rejects.toThrow("batch number");
    const done = await produceOrder(op, o.id, { lotCode: "JAM-1", expiryDate: "2099-01-01" });
    expect(done).toMatchObject({ state: "done", lot_code: "JAM-1" });
    const lots = (await stockReport(boss, { productId: jam })).map((r) => [r.lot_code, r.qty]);
    expect(lots).toEqual([["JAM-1", "20.000000"]]);
  });

  it("keep their bill of materials from being deleted once used", async () => {
    await expect(deleteBom(boss, bom)).rejects.toThrow("Switch it off");
    const spare = await createBom(boss, { productId: cake, lines: [{ productId: flour, qty: "1" }] });
    await deleteBom(boss, spare.id);
  });
});
