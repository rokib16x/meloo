import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCategory, createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { listLocations, type Location } from "../modules/inventory/service";
import { confirmPurchaseOrder, getPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { createReceipt } from "../modules/purchase_stock/service";
import { alertCounts, createAlert, deleteAlert, getAlert, listAlerts, setAlertStage, updateAlert } from "../modules/quality/alerts";
import { listChecks, performCheck, savePoint } from "../modules/quality/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, inspector: Ctx, reader: Ctx, hq: string, main: Location, supplier: string, fries: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("qalert");
  await installModules(t, catalogue, ["purchase", "inventory", "quality"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Contacts Manager", "Products Manager", "Inventory Manager", "Purchasing Manager", "Goods Receiver", "Quality Manager"].map(id));
  inspector = await newUser(t, "ines");
  reader = await newUser(t, "rae");
  await setUserRoles(boss, inspector.userId, [id("Quality Inspector")]);
  await setUserRoles(boss, reader.userId, [id("Quality Reader")]);
  hq = await withTenant(t, rootOutletId);
  main = (await listLocations(boss)).find((l) => l.name === "Main stock")!;
  supplier = (await createParty(boss, { name: "Frost Imports", isSupplier: true })).id;
  const frozen = (await createCategory(boss, "Frozen")).id;
  const u = Object.fromEntries((await listUnits(boss)).units.map((x) => [x.name, x.id]));
  fries = (await createProduct(boss, { sku: "FRY", name: "Fries", uomId: u.kg!, categoryId: frozen, cost: "50", salePrice: "120" })).id;
  await savePoint(boss, { name: "Temperature on arrival", categoryId: frozen, kind: "measure", normMax: "-15", unit: "°C" });
});
afterAll(closePools);

const failedCheck = async () => {
  const o = await confirmPurchaseOrder(boss, (await savePurchaseOrder(boss, { outletId: hq, supplierId: supplier, lines: [{ productId: fries, qty: "10", unitCost: "30" }] })).id);
  const line = (await getPurchaseOrder(boss, o.id)).lines[0]!.id;
  const r = await createReceipt(boss, { orderId: o.id, locationId: main.id, lines: [{ orderLineId: line, qty: "10" }] });
  const check = (await listChecks(inspector, { refType: "receipt", refId: r.id })).rows[0]!;
  await performCheck(inspector, check.id, { measured: "-8", note: "Case was soft" });
  return check;
};

describe("quality alerts", () => {
  it("are raised by a failed check, once, with the product and what the inspector wrote", async () => {
    const check = await failedCheck();
    const alerts = (await listAlerts(inspector, {})).rows;
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ number: "QA-00001", stage: "new", priority: 2, product_name: "Fries", check_id: check.id, title: "Failed check: Temperature on arrival (Fries)" });
    expect(alerts[0]!.description).toContain("Case was soft");
    await performCheck(inspector, check.id, { measured: "-5", note: "Still soft" }); // checked again, fails again
    expect((await listAlerts(inspector, {})).rows).toHaveLength(1);
  });

  it("can be raised by hand, assigned (which takes them on), and found again", async () => {
    const a = await createAlert(inspector, { title: "Label printed wrong", productId: fries, lotCode: "L-77", priority: 3 });
    expect(a).toMatchObject({ number: "QA-00002", stage: "new", priority: 3, lot_code: "L-77" });
    await expect(createAlert(reader, { title: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createAlert(inspector, { title: "" })).rejects.toBeInstanceOf(UserError);
    const taken = await updateAlert(inspector, a.id, { assignedTo: inspector.userId });
    expect(taken).toMatchObject({ stage: "in_progress", assigned_to: inspector.userId });
    expect((await listAlerts(inspector, { mine: true })).rows.map((r) => r.number)).toEqual(["QA-00002"]);
    expect((await listAlerts(inspector, { q: "L-77" })).rows).toHaveLength(1);
    expect((await listAlerts(inspector, { stages: ["new"] })).rows.map((r) => r.number)).toEqual(["QA-00001"]);
  });

  it("are solved only with the cause and the fix written down, and reopened to be changed", async () => {
    const a = (await listAlerts(inspector, { q: "Label" })).rows[0]!;
    await expect(setAlertStage(inspector, a.id, "solved")).rejects.toThrow("root cause");
    await updateAlert(inspector, a.id, { rootCause: "Wrong template loaded" });
    await expect(setAlertStage(inspector, a.id, "solved")).rejects.toThrow("what was done");
    await updateAlert(inspector, a.id, { correctiveAction: "Reprinted and relabelled the lot", preventiveAction: "Template check at the start of each shift" });
    const solved = await setAlertStage(inspector, a.id, "solved");
    expect(solved.solved_at).not.toBeNull();
    await expect(updateAlert(inspector, a.id, { title: "Changed" })).rejects.toThrow("Reopen");
    const reopened = await setAlertStage(inspector, a.id, "in_progress");
    expect(reopened.solved_at).toBeNull();
    expect((await getAlert(inspector, a.id)).preventive_action).toContain("Template check");
    await setAlertStage(inspector, a.id, "solved");
  });

  it("are counted by stage, and only a manager deletes them", async () => {
    expect(await alertCounts(boss)).toEqual({ new: 1, in_progress: 0, solved30: 1 });
    const a = (await listAlerts(boss, { stages: ["new"] })).rows[0]!;
    await expect(deleteAlert(inspector, a.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteAlert(boss, a.id);
    expect((await listAlerts(boss, {})).total).toBe(1);
  });
});
