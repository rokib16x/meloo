import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCategory, createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { listLocations, stockReport, type Location } from "../modules/inventory/service";
import { confirmPurchaseOrder, getPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { createReceipt, validateReceipt } from "../modules/purchase_stock/service";
import { acceptFailed, deletePoint, listChecks, listPoints, performCheck, qualityStats, savePoint } from "../modules/quality/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, inspector: Ctx, hq: string, main: Location, supplier: string, fries: string, rice: string, frozen: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("qual");
  await installModules(t, catalogue, ["purchase", "inventory", "quality"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Contacts Manager", "Products Manager", "Inventory Manager", "Purchasing Manager", "Goods Receiver", "Quality Manager"].map(id));
  inspector = await newUser(t, "ines");
  await setUserRoles(boss, inspector.userId, [id("Quality Inspector")]);
  hq = await withTenant(t, rootOutletId);
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
  supplier = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  frozen = (await createCategory(boss, "Frozen")).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  fries = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, categoryId: frozen, cost: "50", salePrice: "120" })).id;
  rice = (await createProduct(boss, { sku: "RICE", name: "Rice", uomId: u.kg!, cost: "30", salePrice: "60" })).id;
});
afterAll(closePools);

const receipt = async (product: string, qty = "10") => {
  const o = await confirmPurchaseOrder(boss, (await savePurchaseOrder(boss, { outletId: hq, supplierId: supplier, lines: [{ productId: product, qty, unitCost: "30" }] })).id);
  const line = (await getPurchaseOrder(boss, o.id)).lines[0]!.id;
  return createReceipt(boss, { orderId: o.id, locationId: main.id, lines: [{ orderLineId: line, qty }] });
};
const onHand = async (p: string) => (await stockReport(boss, { productId: p })).reduce((n, r) => n + Number(r.qty), 0);

describe("check points", () => {
  it("are defined by product, category or for everything, and measurements need limits", async () => {
    await savePoint(boss, { name: "Temperature on arrival", categoryId: frozen, kind: "measure", normMax: "-15", unit: "°C", instructions: "Probe the middle of a case" });
    await savePoint(boss, { name: "Packaging intact", productId: rice });
    await expect(savePoint(boss, { name: "No limits", kind: "measure" })).rejects.toBeInstanceOf(UserError);
    await expect(savePoint(boss, { name: "Packaging intact" })).rejects.toThrow(/already exists/);
    await expect(savePoint(boss, { name: "Both", productId: rice, categoryId: frozen })).rejects.toBeInstanceOf(UserError);
    await expect(savePoint(inspector, { name: "Nope" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listPoints(inspector)).map((p) => p.name)).toEqual(["Packaging intact", "Temperature on arrival"]);
  });
});

describe("a goods receipt", () => {
  it("gets the checks that apply to its products and is held back until they are done", async () => {
    const r = await receipt(fries);
    const checks = (await listChecks(inspector, { refType: "receipt", refId: r.id })).rows;
    expect(checks.map((c) => [c.point_name, c.state])).toEqual([["Temperature on arrival", "todo"]]);
    await expect(validateReceipt(boss, r.id)).rejects.toThrow(/still to do/);
    expect(await onHand(fries)).toBe(0);
    const done = await performCheck(inspector, checks[0]!.id, { measured: "-18" });
    expect(done).toMatchObject({ state: "pass", measured: "-18.0000" });
    await validateReceipt(boss, r.id);
    expect(await onHand(fries)).toBe(10);
  });

  it("is held back by a failed check until a manager accepts the goods", async () => {
    const r = await receipt(fries, "5");
    const c = (await listChecks(inspector, { refId: r.id })).rows[0]!;
    await expect(performCheck(inspector, c.id, { measured: "abc" })).rejects.toBeInstanceOf(UserError);
    const failed = await performCheck(inspector, c.id, { measured: "-8", note: "Defrosting" });
    expect(failed.state).toBe("fail");
    await expect(validateReceipt(boss, r.id)).rejects.toThrow(/failed/);
    await expect(acceptFailed(inspector, c.id, "ok")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(acceptFailed(boss, c.id, " ")).rejects.toBeInstanceOf(UserError);
    await acceptFailed(boss, c.id, "Used within the hour");
    await validateReceipt(boss, r.id);
    expect(await onHand(fries)).toBe(15);
    const after = (await listChecks(boss, { refId: r.id })).rows[0]!;
    expect(after).toMatchObject({ state: "fail", accepted: true });
    expect(after.note).toMatch(/Defrosting.*Accepted: Used within the hour/);
  });

  it("needs a note for a failed pass/fail check, and a redo clears an acceptance", async () => {
    const r = await receipt(rice);
    const c = (await listChecks(inspector, { refId: r.id })).rows[0]!;
    await expect(performCheck(inspector, c.id, { result: "fail" })).rejects.toThrow(/what was wrong/);
    await expect(performCheck(inspector, c.id, {})).rejects.toThrow(/pass or fail/);
    await performCheck(inspector, c.id, { result: "fail", note: "Torn bags" });
    await acceptFailed(boss, c.id, "Re-bagged");
    await performCheck(inspector, c.id, { result: "pass" });
    expect((await listChecks(boss, { refId: r.id })).rows[0]).toMatchObject({ state: "pass", accepted: false });
    await validateReceipt(boss, r.id);
  });

  it("is not held back by anything for a product with no check point", async () => {
    const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
    const salt = (await createProduct(boss, { sku: "SALT", name: "Salt", uomId: u.kg!, cost: "5", salePrice: "9" })).id;
    const r = await receipt(salt, "3");
    expect((await listChecks(boss, { refId: r.id })).total).toBe(0);
    await validateReceipt(boss, r.id);
  });
});

describe("figures", () => {
  it("count what is open and the pass rate of the last 30 days, and points in use can't be deleted", async () => {
    const stats = await qualityStats(boss);
    expect(stats).toMatchObject({ todo: 0, failed: 0 });
    expect(stats.passedLast30 + stats.failedLast30).toBeGreaterThanOrEqual(3);
    expect(stats.passRate).not.toBeNull();
    const p = (await listPoints(boss)).find((x) => x.name === "Packaging intact")!;
    await expect(deletePoint(boss, p.id)).rejects.toThrow(/Switch it off/);
    await savePoint(boss, { id: p.id, name: p.name, productId: rice, isActive: false } as never);
    expect((await listPoints(boss)).map((x) => x.name)).toEqual(["Temperature on arrival"]);
  });
});

describe("quality over the API", () => {
  it("defines a point, then records a check", async () => {
    const { handle } = await import("../src/platform/api/http");
    const { createApiToken } = await import("../src/platform/api/tokens");
    const W = await createApiToken(boss, "w", "write");
    const call = async (method: string, path: string, body?: unknown) => {
      const [p] = path.split("?");
      const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
      return { status: res.status, json: await res.json() };
    };
    const point = await call("POST", "quality-points", { name: "Smell test" });
    expect(point.status).toBe(201);
    const r = await receipt(rice, "1");
    const checks = await call("GET", `quality-checks?filter[refId][eq]=${r.id}`);
    const smell = checks.json.data.find((c: { pointName: string }) => c.pointName === "Smell test");
    expect(smell.state).toBe("todo");
    expect((await call("POST", `quality-checks/${smell.id}/perform`, { result: "pass" })).status).toBe(200);
  });
});
