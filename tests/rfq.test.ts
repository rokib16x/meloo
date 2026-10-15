import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { awardRfq, cancelRfq, createRfq, getRfq, listRfqs, recordQuote } from "../modules/purchase/rfq";
import { getPurchaseOrder } from "../modules/purchase/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, reader: Ctx, hq: string, p1: string, p2: string, a: string, b: string, c: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("rfq");
  await installModules(t, catalogue, ["purchase"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Purchasing Manager"].map(id));
  reader = await newUser(t, "rae");
  await setUserRoles(boss, reader.userId, [id("Purchasing Reader")]);
  hq = await withTenant(t, rootOutletId);
  const unit = (await listUnits(boss)).units[0]!.id;
  [p1, p2] = await Promise.all(["R1", "R2"].map(async (s) => (await createProduct(boss, { sku: s, name: `Item ${s}`, uomId: unit })).id)) as [string, string];
  [a, b, c] = await Promise.all(["A", "B", "C"].map(async (n) => (await createParty(boss, { name: `Supplier ${n}`, isSupplier: true })).id)) as [string, string, string];
});
afterAll(closePools);

describe("requests for quotation", () => {
  it("compares complete quotes, marks the cheapest, and turns the winner into a draft order", async () => {
    const r = await createRfq(boss, { lines: [{ productId: p1, qty: "10" }, { productId: p2, qty: "5" }], supplierIds: [a, b, c] });
    let v = await getRfq(boss, r.id);
    await recordQuote(boss, r.id, a, { [v.lines[0]!.id]: "10", [v.lines[1]!.id]: "20" }); // 100 + 100 = 200
    await recordQuote(boss, r.id, b, { [v.lines[0]!.id]: "9", [v.lines[1]!.id]: "21" }); // 90 + 105 = 195
    await recordQuote(boss, r.id, c, { [v.lines[0]!.id]: "5" }); // cheap but incomplete
    v = await getRfq(boss, r.id);
    expect(v.suppliers.map((s) => [s.name, s.total, s.best])).toEqual([["Supplier A", "200.00", false], ["Supplier B", "195.00", true], ["Supplier C", null, false]]);
    await expect(awardRfq(boss, { rfqId: r.id, supplierId: c, outletId: hq })).rejects.toThrow(/hasn't quoted every line/);
    const { orderId } = await awardRfq(boss, { rfqId: r.id, supplierId: b, outletId: hq });
    const order = await getPurchaseOrder(boss, orderId);
    expect(order).toMatchObject({ status: "draft", supplier_id: b, subtotal: "195.00" });
    expect((await listRfqs(boss))[0]).toMatchObject({ number: r.number, status: "awarded", suppliers: 3, quoted: 3, order_id: orderId });
    await expect(recordQuote(boss, r.id, a, {})).rejects.toThrow(/closed/);
  });

  it("needs two suppliers, refuses strangers and readers, and can be cancelled", async () => {
    await expect(createRfq(boss, { lines: [{ productId: p1, qty: "1" }], supplierIds: [a] })).rejects.toThrow(/at least two/);
    await expect(createRfq(reader, { lines: [{ productId: p1, qty: "1" }], supplierIds: [a, b] })).rejects.toBeInstanceOf(ForbiddenError);
    const r = await createRfq(boss, { lines: [{ productId: p1, qty: "1" }], supplierIds: [a, b] });
    await expect(recordQuote(boss, r.id, c, {})).rejects.toThrow(/wasn't asked/);
    await cancelRfq(boss, r.id);
    await expect(cancelRfq(boss, r.id)).rejects.toThrow(/Only an open/);
  });
});
