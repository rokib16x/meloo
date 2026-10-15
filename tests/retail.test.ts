import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createParty } from "../modules/contacts/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock } from "../modules/inventory/service";
import { checkout, closeSession, createRegister, lookupCode, openSession, quotePrices } from "../modules/pos/service";
import { addBarcode, assignCustomerList, createPriceList, listBarcodes, listPriceLists, listPrices, removeBarcode, setListActive, setPrice } from "../modules/retail/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string;
let boss: Ctx, cashier: Ctx;
let hq: string, soda: string, water: string, wholesaler: string, shift: string;
let everyday: string, wholesale: string;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("retail");
  await installModules(t, catalogue, ["retail", "pos", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Products Manager", "Contacts Manager", "Inventory Manager", "Retail Manager", "POS Manager (stock)"].map(id));
  cashier = await newUser(t, "cass");
  await setUserRoles(boss, cashier.userId, [id("Cashier (stock)")]);
  hq = await withTenant(t, rootOutletId);
  const u = (await listUnits(boss)).units;
  const unit = u.find((x) => x.name === "pcs")?.id ?? u[0]!.id;
  soda = (await createProduct(boss, { sku: "SODA", name: "Soda", barcode: "8901", uomId: unit, cost: "60", salePrice: "100" })).id;
  water = (await createProduct(boss, { sku: "WTR", name: "Water", uomId: unit, cost: "30", salePrice: "50" })).id;
  const main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
  await receiveStock(boss, { productId: soda, toLocationId: main, qty: "200", unitCost: "60" });
  await receiveStock(boss, { productId: water, toLocationId: main, qty: "200", unitCost: "30" });
  wholesaler = (await createParty(boss, { name: "Corner Mart", isCustomer: true })).id;
  const reg = (await createRegister(boss, { outletId: hq, name: "Front", defaultTaxRate: "0" })).id;
  shift = (await openSession(cashier, { registerId: reg, openingCash: "0" })).id;
});
afterAll(closePools);

describe("barcodes", () => {
  it("a carton barcode adds a whole pack; codes can't be reused", async () => {
    await addBarcode(boss, { productId: soda, code: "CARTON-SODA", packQty: "12", label: "Carton of 12" });
    await expect(addBarcode(boss, { productId: soda, code: "CARTON-SODA" })).rejects.toThrow("already used");
    await expect(addBarcode(boss, { productId: water, code: "8901" })).rejects.toThrow("already on Soda");
    expect((await listBarcodes(boss, soda)).map((b) => [b.code, b.pack_qty])).toEqual([["CARTON-SODA", "12.000000"]]);
  });

  it("scanning finds the product by barcode, carton code, or SKU", async () => {
    expect(await lookupCode(cashier, "8901")).toMatchObject({ name: "Soda", qty: "1" });
    expect(await lookupCode(cashier, "CARTON-SODA")).toMatchObject({ name: "Soda", qty: "12.000000" });
    expect(await lookupCode(cashier, "wtr")).toMatchObject({ name: "Water", qty: "1" });
    expect(await lookupCode(cashier, "nope")).toBeNull();
  });

  it("only retail managers manage barcodes and lists", async () => {
    await expect(addBarcode(cashier, { productId: soda, code: "X-123" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createPriceList(cashier, { name: "Mine" })).rejects.toBeInstanceOf(ForbiddenError);
    const b = (await listBarcodes(boss, soda))[0]!;
    await removeBarcode(boss, b.id);
    expect(await lookupCode(cashier, "CARTON-SODA")).toBeNull();
  });
});

describe("price lists", () => {
  it("quantity breaks, customer lists, dates and the on/off switch", async () => {
    everyday = (await createPriceList(boss, { name: "Everyday", isDefault: true })).id;
    wholesale = (await createPriceList(boss, { name: "Wholesale" })).id;
    await expect(createPriceList(boss, { name: "Another default", isDefault: true })).rejects.toThrow("already a default");
    await expect(createPriceList(boss, { name: "Everyday" })).rejects.toThrow("already exists");
    await setPrice(boss, { listId: everyday, productId: soda, price: "95" });
    await setPrice(boss, { listId: everyday, productId: soda, minQty: "12", price: "80" });
    await setPrice(boss, { listId: wholesale, productId: soda, price: "70" });
    await assignCustomerList(boss, wholesaler, wholesale);
    const old = (await createPriceList(boss, { name: "Old promo", isDefault: false, startsOn: "2020-01-01", endsOn: "2020-02-01" })).id;
    await setPrice(boss, { listId: old, productId: water, price: "1" });
    expect((await listPrices(boss, everyday)).map((p) => [p.min_qty, p.price])).toEqual([["1.000000", "95.0000"], ["12.000000", "80.0000"]]);

    const q = (customerId: string | undefined, lines: [string, string][]) => quotePrices(cashier, { outletId: hq, customerId, lines: lines.map(([productId, qty]) => ({ productId, qty })) });
    expect(await q(undefined, [[soda, "1"], [soda, "11"], [soda, "12"], [water, "1"]])).toEqual(["95.0000", "95.0000", "80.0000", "50.0000"]);
    expect(await q(wholesaler, [[soda, "1"], [water, "1"]])).toEqual(["70.0000", "50.0000"]);
    // Switched off: back to the product's own price.
    await setListActive(boss, everyday, false);
    expect(await q(undefined, [[soda, "12"]])).toEqual(["100.0000"]);
    await setListActive(boss, everyday, true);
    expect((await listPriceLists(boss)).find((l) => l.name === "Wholesale")).toMatchObject({ prices: 1, customers: 1 });
  });

  it("the till charges the list price; a hand-typed price is left alone", async () => {
    const o = await checkout(cashier, { sessionId: shift, lines: [{ productId: soda, qty: "12" }], payments: [{ method: "cash", amount: "960" }] });
    expect(o.total).toBe("960.00");
    expect(o.lines[0]!.unit_price).toBe("80.0000");
    const w = await checkout(cashier, { sessionId: shift, customerId: wholesaler, lines: [{ productId: soda, qty: "2" }], payments: [{ method: "cash", amount: "140" }] });
    expect(w.total).toBe("140.00");
    // A cashier may not type a price.
    await expect(checkout(cashier, { sessionId: shift, lines: [{ productId: soda, qty: "1", unitPrice: "1" }], payments: [{ method: "cash", amount: "1" }] })).rejects.toThrow("permission to change prices");
    await closeSession(cashier, { sessionId: shift, countedCash: "1100" });
  });
});
