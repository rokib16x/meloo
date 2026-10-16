import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock } from "../modules/inventory/service";
import { createBom, createOrder, confirmOrder, produceOrder } from "../modules/manufacturing/service";
import {
  deleteWorkCenter, finishWorkOrder, listOperations, listWorkCenters, listWorkOrders, operationCost, productionReport, saveOperations, saveWorkCenter, startWorkOrder, workCenterReport,
} from "../modules/manufacturing/routing";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, op: Ctx, reader: Ctx;
let main: string, flour: string, cake: string, bom: string, oven: string, pack: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("routing");
  await installModules(t, catalogue, ["manufacturing"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Manufacturing Manager", "Inventory Manager", "Products Manager"].map(id));
  op = await newUser(t, "olga");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, op.userId, [id("Production Operator")]);
  await setUserRoles(boss, reader.userId, [id("Manufacturing Reader")]);
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  flour = (await createProduct(boss, { sku: "FLR", name: "Flour", uomId: u.kg!, cost: "10", salePrice: "15" })).id;
  cake = (await createProduct(boss, { sku: "CKE", name: "Cake", uomId: u.pcs!, cost: "0", salePrice: "100" })).id;
  await receiveStock(boss, { productId: flour, toLocationId: main, qty: "100", unitCost: "10" });
  bom = (await createBom(boss, { productId: cake, qtyProduced: "4", lines: [{ productId: flour, qty: "2" }] })).id;
});
afterAll(closePools);

describe("work centres and operations", () => {
  it("are kept by managers and read by everyone with access", async () => {
    oven = (await saveWorkCenter(boss, { name: "Oven", code: "OV", costPerHour: "600" })).id;
    pack = (await saveWorkCenter(boss, { name: "Packing", costPerHour: "120" })).id;
    expect((await listWorkCenters(reader)).map((c) => c.name)).toEqual(["Oven", "Packing"]);
    await expect(saveWorkCenter(op, { name: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveWorkCenter(boss, { name: "Oven" })).rejects.toThrow(/already used/);
    await expect(saveWorkCenter(boss, { name: "x", costPerHour: "abc" })).rejects.toThrow(/number/);
    const ops = await saveOperations(boss, bom, [{ name: "Bake", workCenterId: oven, minutes: "40" }, { name: "Pack", workCenterId: pack, minutes: "10" }]);
    expect(ops.map((o) => [o.seq, o.name, o.work_center_name, o.minutes])).toEqual([[1, "Bake", "Oven", "40.00"], [2, "Pack", "Packing", "10.00"]]);
    await expect(saveOperations(op, bom, [])).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveOperations(boss, bom, [{ name: "", workCenterId: oven, minutes: "5" }])).rejects.toThrow(/Name every/);
    await expect(deleteWorkCenter(boss, oven)).rejects.toThrow(/still used/);
  });

  it("become work orders when an order is confirmed, scaled to the quantity, and gate producing", async () => {
    const order = await createOrder(boss, { bomId: bom, qty: "8", locationId: main });
    expect(await listWorkOrders(boss, { orderId: order.id })).toEqual([]);
    await confirmOrder(boss, order.id);
    const wo = await listWorkOrders(boss, { orderId: order.id });
    expect(wo.map((w) => [w.seq, w.name, w.planned_minutes, w.state])).toEqual([[1, "Bake", "80.00", "pending"], [2, "Pack", "20.00", "pending"]]);

    await expect(produceOrder(boss, order.id)).rejects.toThrow(/Finish the 2 open work orders/);
    await expect(startWorkOrder(boss, wo[1]!.id)).rejects.toThrow(/earlier steps/);
    await startWorkOrder(op, wo[0]!.id);
    await expect(startWorkOrder(boss, wo[0]!.id)).rejects.toThrow(/already started/);
    await expect(finishWorkOrder(boss, wo[1]!.id)).rejects.toThrow(/Start the step/);
    const done1 = await finishWorkOrder(op, wo[0]!.id, "90");
    expect(done1).toMatchObject({ state: "done", actual_minutes: "90.00" });
    await startWorkOrder(boss, wo[1]!.id);
    await finishWorkOrder(boss, wo[1]!.id, "15");
    await expect(finishWorkOrder(boss, wo[1]!.id)).rejects.toThrow(/Start the step/);

    // 90 min at 600/h = 900, 15 min at 120/h = 30
    expect(await operationCost(boss, order.id)).toBe("930.00");
    expect(await operationCost(op, order.id)).toBeNull();
    const made = await produceOrder(boss, order.id);
    expect(made.state).toBe("done");
  });

  it("only work on confirmed orders and refuse people who may not write", async () => {
    const draft = await createOrder(boss, { bomId: bom, qty: "4", locationId: main });
    await confirmOrder(boss, draft.id);
    const [first] = await listWorkOrders(boss, { orderId: draft.id });
    await expect(startWorkOrder(reader, first!.id)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("report per work centre and per product", async () => {
    const rows = await workCenterReport(boss);
    const oven_ = rows.find((r) => r.label === "Oven")!;
    expect(oven_).toMatchObject({ steps: 2, done: 1, planned_minutes: "80.00", actual_minutes: "90.00", efficiency: "89", cost: "900.00" });
    expect((await workCenterReport(op)).every((r) => r.cost === null)).toBe(true);
    const prod = await productionReport(boss, { by: "product" });
    expect(prod).toEqual([{ key: "Cake", label: "Cake", orders: 1, qty: "8.000000", parts_cost: "40.00" }]);
    expect((await productionReport(boss, { by: "month", days: 30 }))[0]!.orders).toBe(1);
    expect((await productionReport(op, { by: "product" }))[0]!.parts_cost).toBeNull();
    expect(await listOperations(boss, bom)).toHaveLength(2);
  });
});

describe("work orders over the API", () => {
  it("lists work centres and runs a step through its actions", async () => {
    const { handle } = await import("../src/platform/api/http");
    const { createApiToken } = await import("../src/platform/api/tokens");
    const W = await createApiToken(boss, "w", "write");
    const call = async (method: string, path: string, body?: unknown) => {
      const [p] = path.split("?");
      const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
      return { status: res.status, json: await res.json() };
    };
    expect((await call("GET", "work-centers")).json.data.map((c: { name: string }) => c.name)).toEqual(["Oven", "Packing"]);
    const order = await createOrder(boss, { bomId: bom, qty: "4", locationId: main });
    await confirmOrder(boss, order.id);
    const list = await call("GET", `work-orders?filter[orderId]=${order.id}&sort=seq`);
    expect(list.json.data).toHaveLength(2);
    const first = list.json.data[0];
    expect(first).toMatchObject({ name: "Bake", state: "pending", orderNumber: order.number });
    expect((await call("POST", `work-orders/${first.id}/start`)).json.data.state).toBe("in_progress");
    expect((await call("POST", `work-orders/${first.id}/finish`, { minutes: "35" })).json.data).toMatchObject({ state: "done", actualMinutes: "35.00" });
    const created = await call("POST", "work-centers", { name: "Cooling rack", costPerHour: "10" });
    expect(created.status).toBe(201);
  });
});
