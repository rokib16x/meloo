import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProduct, listUnits } from "../modules/catalog/service";
import { createParty } from "../modules/contacts/service";
import { createPriceList, createPromo, setPrice } from "../modules/retail/service";
import { chooseOptionalLine, confirmSalesOrder, deleteSalesTemplate, getSalesOrder, listSalesTemplates, quoteFromTemplate, saveSalesOrder, saveTemplateFromQuote } from "../modules/sales/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let boss: Ctx, seller: Ctx, hq: string, cust: string, desk: string, chair: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("salesx");
  await installModules(t, catalogue, ["sales", "retail"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Sales Manager", "Retail Manager"].map(id));
  seller = await newUser(t, "sam");
  await setUserRoles(boss, seller.userId, [id("Salesperson")]);
  hq = await withTenant(t, rootOutletId);
  const unit = (await listUnits(boss)).units[0]!.id;
  desk = (await createProduct(boss, { sku: "DESK", name: "Desk", uomId: unit, kind: "service", salePrice: "1000" })).id;
  chair = (await createProduct(boss, { sku: "CHAIR", name: "Chair", uomId: unit, kind: "service", salePrice: "200" })).id;
  cust = (await createParty(boss, { name: "Office Co", isCustomer: true })).id;
});
afterAll(closePools);

describe("sales prices from price lists and promotions", () => {
  it("prices lines nobody priced by hand, and leaves typed prices alone", async () => {
    const list = await createPriceList(boss, { name: "Default", isDefault: true });
    await setPrice(boss, { listId: list.id, productId: desk, price: "900" });
    await setPrice(boss, { listId: list.id, productId: desk, minQty: "5", price: "800" });
    const q = await saveSalesOrder(seller, { outletId: hq, customerId: cust, lines: [{ productId: desk, qty: "1" }, { productId: desk, qty: "5" }, { productId: chair, qty: "1", unitPrice: "150" }, { productId: chair, qty: "1" }] });
    const lines = (await getSalesOrder(seller, q.id)).lines.map((l) => l.unit_price);
    expect(lines).toEqual(["900.0000", "800.0000", "150.0000", "200.0000"]);
    await createPromo(boss, { name: "Chair sale", productId: chair, kind: "percent", value: "10" });
    const q2 = await saveSalesOrder(seller, { outletId: hq, customerId: cust, lines: [{ productId: chair, qty: "2" }] });
    expect((await getSalesOrder(seller, q2.id)).lines[0]!.unit_price).toBe("180.0000");
  });
});

describe("optional lines", () => {
  it("are left out of the total until chosen, and dropped when the order is confirmed", async () => {
    const q = await saveSalesOrder(seller, { outletId: hq, customerId: cust, lines: [{ productId: desk, qty: "1", unitPrice: "1000" }, { productId: chair, qty: "2", unitPrice: "200", optional: true }, { productId: chair, qty: "1", unitPrice: "50", optional: true }] });
    expect((await getSalesOrder(seller, q.id)).total).toBe("1000.00");
    const chairs = (await getSalesOrder(seller, q.id)).lines.filter((l) => l.is_optional);
    await chooseOptionalLine(seller, chairs[0]!.id);
    expect((await getSalesOrder(seller, q.id)).total).toBe("1400.00");
    await confirmSalesOrder(boss, q.id);
    const done = await getSalesOrder(boss, q.id);
    expect(done.lines).toHaveLength(2); // the declined 50 option is gone
    expect(done.total).toBe("1400.00");
    await expect(saveSalesOrder(seller, { outletId: hq, customerId: cust, lines: [{ productId: chair, qty: "1", unitPrice: "1", optional: true }] })).rejects.toThrow(/firm one/);
  });
});

describe("quotation templates", () => {
  it("makes a new quote from a saved one, priced today, with its validity", async () => {
    const q = await saveSalesOrder(seller, { outletId: hq, customerId: cust, note: "Standard terms apply.", lines: [{ productId: desk, qty: "2", unitPrice: "1" }, { productId: chair, qty: "4", unitPrice: "1", optional: true }] });
    await saveTemplateFromQuote(seller, q.id, { name: "Office starter", validityDays: 14 });
    await expect(saveTemplateFromQuote(seller, q.id, { name: "Office starter" })).rejects.toThrow(/already exists/);
    const t = (await listSalesTemplates(seller))[0]!;
    const q2 = await quoteFromTemplate(seller, { templateId: t.id, customerId: cust, outletId: hq });
    const v = await getSalesOrder(seller, q2.id);
    expect(v.lines.map((l) => [l.qty, l.unit_price, l.is_optional])).toEqual([["2.000000", "900.0000", false], ["4.000000", "180.0000", true]]); // today's prices, not the ones typed then
    expect(v.note).toBe("Standard terms apply.");
    expect(v.valid_until).toBe(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
    await expect(deleteSalesTemplate(seller, t.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteSalesTemplate(boss, t.id);
  });
});

describe("field rules on sales orders", () => {
  it("hide the amounts from people who aren't in the allowed group, in the order and in the list", async () => {
    const { setFieldRule } = await import("../src/platform/security/fields");
    const { listSalesOrders } = await import("../modules/sales/service");
    const q = await saveSalesOrder(seller, { outletId: hq, customerId: cust, lines: [{ productId: desk, qty: "1", unitPrice: "1000" }] });
    await setFieldRule(boss, catalogue, { entity: "sales.order", field: "total", readGroups: ["sales.manager"], writeGroups: [] });
    expect((await getSalesOrder(seller, q.id) as unknown as Record<string, unknown>).total).toBeUndefined();
    expect((await getSalesOrder(boss, q.id)).total).toBe("1000.00");
    expect((await listSalesOrders(seller)).rows.every((r) => (r as unknown as Record<string, unknown>).total === undefined)).toBe(true);
    await setFieldRule(boss, catalogue, { entity: "sales.order", field: "total", readGroups: [], writeGroups: [] });
    expect((await getSalesOrder(seller, q.id)).total).toBe("1000.00");
  });
});
