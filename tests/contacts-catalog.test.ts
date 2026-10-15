import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty, deleteParty, getParty, listParties, updateParty } from "../modules/contacts/service";
import {
  convertQty, createCategory, createProduct, createUnit, deleteCategory, deleteProduct, getProduct,
  listCategories, listProducts, listUnits, updateProduct,
} from "../modules/catalog/service";
import { NotFoundError } from "../src/platform/data/crud";
import { UserError } from "../src/platform/errors";
import { installModules, uninstallModule } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withAdmin, withTenant } from "./helpers";

let t: string, t2: string;
let manager: Ctx, staff: Ctx, reader: Ctx, none: Ctx, pm: Ctx, viewer: Ctx;
let kg: string, g: string, pcs: string, dozen: string;

const units = async (c: Ctx) => Object.fromEntries((await listUnits(c)).units.map((u) => [u.name, u.id]));

beforeAll(async () => {
  await freshDb();
  t = await newTenant("cc");
  await installModules(t, catalogue, ["contacts", "catalog"]);
  manager = await newUser(t, "marta", "Contacts Manager");
  staff = await newUser(t, "sven", "Contacts Staff");
  reader = await newUser(t, "rita", "Contacts Reader");
  none = await newUser(t, "nia");
  pm = await newUser(t, "pia", "Products Manager");
  viewer = await newUser(t, "vik", "Products Viewer");
  const u = await units(pm);
  ({ kg, g, pcs, dozen } = u as Record<string, string> as { kg: string; g: string; pcs: string; dozen: string });
  t2 = await newTenant("cc2");
  await installModules(t2, catalogue, ["contacts", "catalog"]);
});
afterAll(closePools);

describe("contacts", () => {
  it("creates, reads, updates, filters and searches", async () => {
    const a = await createParty(staff, { name: "  Star Kebab  ", email: "orders@starkebab.test", taxId: "BIN-100", isCustomer: true });
    expect(a).toMatchObject({ name: "Star Kebab", country: "BD", is_customer: true, is_supplier: false, tax_id: "BIN-100" });
    await createParty(staff, { name: "Frost Imports", isSupplier: true, phone: "+8801700000000" });
    await createParty(staff, { name: "Both Ltd", isSupplier: true, isCustomer: true });

    expect((await listParties(reader)).total).toBe(3);
    expect((await listParties(reader, { role: "customer" })).rows.map((p) => p.name)).toEqual(["Both Ltd", "Star Kebab"]);
    expect((await listParties(reader, { role: "supplier" })).rows.map((p) => p.name)).toEqual(["Both Ltd", "Frost Imports"]);
    expect((await listParties(reader, { q: "kebab" })).rows.map((p) => p.name)).toEqual(["Star Kebab"]);
    expect((await listParties(reader, { q: "8801700" })).rows.map((p) => p.name)).toEqual(["Frost Imports"]);
    expect((await listParties(reader, { q: "100%" })).total).toBe(0); // wildcard characters are literal

    const updated = await updateParty(staff, a.id, { name: "Star Kebab House", isCustomer: true, taxId: "BIN-100", city: "Dhaka" });
    expect(updated).toMatchObject({ name: "Star Kebab House", city: "Dhaka" });
    expect((await getParty(reader, a.id)).name).toBe("Star Kebab House");
  });

  it("validates input with messages a person can act on", async () => {
    await expect(createParty(staff, { name: " " })).rejects.toThrow("Enter a name.");
    await expect(createParty(staff, { name: "X", email: "nope" })).rejects.toThrow("valid email");
    await expect(createParty(staff, { name: "X", country: "Bangladesh" })).rejects.toThrow("two-letter");
  });

  it("BIN/TIN is unique within a company but may repeat across companies", async () => {
    await expect(createParty(staff, { name: "Dup", taxId: "BIN-100" })).rejects.toThrow("already has this BIN/TIN");
    await expect(createParty(staff, { name: "Dup", taxId: "BIN-100" })).rejects.toBeInstanceOf(UserError);
    const other = await newUser(t2, "olly", "Contacts Staff");
    expect((await createParty(other, { name: "Other tenant", taxId: "BIN-100" })).tax_id).toBe("BIN-100");
  });

  it("permissions: reader reads, staff edits, only managers delete, no role means nothing", async () => {
    const p = await createParty(staff, { name: "To Delete" });
    await expect(createParty(reader, { name: "No" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateParty(reader, p.id, { name: "No" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteParty(staff, p.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listParties(none)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteParty(manager, p.id);
    await expect(getParty(manager, p.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("is tenant-isolated even when asking for another company's record by id", async () => {
    const mine = (await listParties(reader)).rows[0]!;
    const other = await newUser(t2, "otto", "Contacts Reader");
    await expect(getParty(other, mine.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it("writes an audit trail", async () => {
    const actions = await withTenant(t, async (tx) => (await tx.query("SELECT DISTINCT action FROM audit_log WHERE entity = 'contacts.party'")).rows.map((r) => r.action));
    expect(actions.sort()).toEqual(["create", "delete", "update"]);
  });
});

describe("units of measure", () => {
  it("every company starts with common units", async () => {
    const { units: all, categories } = await listUnits(viewer);
    expect(categories.map((c) => c.name)).toEqual(["Unit", "Volume", "Weight"]);
    expect(all.map((u) => u.name).sort()).toEqual(["L", "dozen", "g", "kg", "mL", "pair", "pcs", "tonne"]);
  });

  it("converts exactly, with no floating-point drift", async () => {
    const run = (q: string, a: string, b: string) => withTenant(t, (tx) => convertQty(tx, q, a, b));
    expect(Number(await run("1.5", kg, g))).toBe(1500);
    expect(Number(await run("250", g, kg))).toBe(0.25);
    expect(Number(await run("2.5", dozen, pcs))).toBe(30);
    expect(Number(await run("0.1", kg, g)) + Number(await run("0.2", kg, g))).toBe(300); // 0.1 + 0.2 kg, in grams
    expect(await run("0.3", kg, kg)).toMatch(/^0\.3/);
  });

  it("refuses to convert between different kinds of unit", async () => {
    await expect(withTenant(t, (tx) => convertQty(tx, "1", kg, pcs))).rejects.toThrow("different things");
  });

  it("managers can add units; viewers cannot", async () => {
    const { categories } = await listUnits(pm);
    const weight = categories.find((c) => c.name === "Weight")!.id;
    const carton = await createUnit(pm, { categoryId: weight, name: "carton 10kg", ratio: "10" });
    expect(carton).toMatchObject({ name: "carton 10kg", is_base: false });
    expect(Number(await withTenant(t, (tx) => convertQty(tx, "3", carton.id, g)))).toBe(30000);
    await expect(createUnit(pm, { categoryId: weight, name: "carton 10kg", ratio: "10" })).rejects.toThrow("already exists");
    await expect(createUnit(pm, { categoryId: weight, name: "bad", ratio: "-1" })).rejects.toBeInstanceOf(UserError);
    await expect(createUnit(viewer, { categoryId: weight, name: "x", ratio: "2" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("products", () => {
  it("creates products with exact money and validates the rest", async () => {
    const cat = await createCategory(pm, "Frozen");
    const fries = await createProduct(pm, {
      sku: "FRY-25", barcode: "8901234567890", name: "Crinkle Fries 2.5kg", uomId: kg, categoryId: cat.id,
      salePrice: "1234.5", cost: 1000.1, tracking: "lot_expiry",
    });
    expect(fries).toMatchObject({ sku: "FRY-25", sale_price: "1234.5000", cost: "1000.1000", tracking: "lot_expiry", kind: "goods", is_active: true });

    await expect(createProduct(pm, { sku: "X", name: "X", uomId: kg, salePrice: "-1" })).rejects.toThrow("Enter an amount");
    await expect(createProduct(pm, { sku: "X", name: "X", uomId: kg, salePrice: "1.23456" })).rejects.toThrow("Enter an amount");
    await expect(createProduct(pm, { sku: "X", name: "X", uomId: "nope" })).rejects.toThrow("Choose a unit");
    await expect(createProduct(pm, { sku: "X", name: "X", uomId: pcs, kind: "service", tracking: "lot" })).rejects.toThrow("Services can't be tracked");
    await expect(createProduct(pm, { sku: "  ", name: "X", uomId: pcs })).rejects.toThrow("Enter a product code");
  });

  it("SKU and barcode are unique within a company, free across companies", async () => {
    await expect(createProduct(pm, { sku: "FRY-25", name: "Other", uomId: kg })).rejects.toThrow("code (SKU)");
    await expect(createProduct(pm, { sku: "FRY-30", barcode: "8901234567890", name: "Other", uomId: kg })).rejects.toThrow("barcode");
    const other = await newUser(t2, "pam", "Products Manager");
    const u2 = Object.fromEntries((await listUnits(other)).units.map((u) => [u.name, u.id]));
    expect((await createProduct(other, { sku: "FRY-25", barcode: "8901234567890", name: "Same code, other company", uomId: u2.kg! })).sku).toBe("FRY-25");
  });

  it("a product can't use another company's unit", async () => {
    const foreignKg = Object.fromEntries((await listUnits(await newUser(t2, "uli", "Products Viewer"))).units.map((u) => [u.name, u.id])).kg!;
    await expect(createProduct(pm, { sku: "LEAK", name: "Leak", uomId: foreignKg })).rejects.toThrow(); // foreign key can't see it
  });

  it("lists, searches by name, code and barcode, filters, pages", async () => {
    await createProduct(pm, { sku: "CHK-1", name: "Chicken Wings 1kg", uomId: kg, tracking: "lot_expiry" });
    await createProduct(pm, { sku: "SVC-DEL", name: "Delivery", uomId: pcs, kind: "service" });
    await createProduct(pm, { sku: "OLD-1", name: "Old item", uomId: pcs, isActive: false });

    expect((await listProducts(viewer)).rows.map((p) => p.name)).toEqual(["Chicken Wings 1kg", "Crinkle Fries 2.5kg", "Delivery"]);
    expect((await listProducts(viewer, { includeInactive: true })).total).toBe(4);
    expect((await listProducts(viewer, { q: "wings" })).rows.map((p) => p.sku)).toEqual(["CHK-1"]);
    expect((await listProducts(viewer, { q: "8901234567890" })).rows.map((p) => p.sku)).toEqual(["FRY-25"]);
    const cat = (await listCategories(viewer))[0]!;
    expect((await listProducts(viewer, { categoryId: cat.id })).rows.map((p) => p.sku)).toEqual(["FRY-25"]);
    expect((await listProducts(viewer, { pageSize: 2, page: 2 })).rows).toHaveLength(1);
  });

  it("updates, and permissions follow the roles", async () => {
    const p = (await listProducts(viewer, { q: "CHK-1" })).rows[0]!;
    const changed = await updateProduct(pm, p.id, { sku: "CHK-1", name: "Chicken Wings 1kg", uomId: kg, salePrice: "450", tracking: "lot_expiry" });
    expect(changed.sale_price).toBe("450.0000");
    await expect(updateProduct(viewer, p.id, { sku: "CHK-1", name: "Hack", uomId: kg })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteProduct(viewer, p.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createProduct(viewer, { sku: "N", name: "N", uomId: kg })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await getProduct(viewer, p.id)).sale_price).toBe("450.0000");
  });

  it("categories: unique names; deleting one that is in use is refused", async () => {
    await expect(createCategory(pm, "Frozen")).rejects.toThrow("already exists");
    const cat = (await listCategories(pm)).find((c) => c.name === "Frozen")!;
    await expect(deleteCategory(pm, cat.id)).rejects.toThrow("still use");
    const spare = await createCategory(pm, "Spare");
    await deleteCategory(pm, spare.id);
  });
});

describe("uninstalling removes the data but not other tenants' data", () => {
  it("removes catalog rows for this company only", async () => {
    await uninstallModule(t, catalogue, "catalog");
    const mine = await withTenant(t, async (tx) => (await tx.query("SELECT to_regclass('product') IS NOT NULL AS ok, (SELECT count(*)::int FROM product) AS n")).rows[0]);
    expect(mine).toEqual({ ok: true, n: 0 });
    const theirs = await withAdmin(async (tx) => (await tx.query("SELECT count(*)::int AS n FROM product WHERE tenant_id = $1", [t2])).rows[0].n);
    expect(theirs).toBe(1);
  });
});
