import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listJournals } from "../modules/accounting/service";
import { createProduct, listUnits } from "../modules/catalog/service";
import { getSettings, listShopProducts, listWebOrders, placeOrder, priceCart, publicCatalogue, publicShop, saveSettings, setPublished } from "../modules/shop/service";
import { listSalesOrders } from "../modules/sales/service";
import { listInvoices } from "../modules/billing/service";
import { listParties } from "../modules/contacts/service";
import { finishTestPayment, saveProvider, viewPayLink, startPayment } from "../modules/payments_online/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { rootOutletId } from "../src/platform/org/outlets";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { UserError } from "../src/platform/errors";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, seller: Ctx, clerk: Ctx, hq: string, bank: string;
let cake: string, tea: string, hidden: string, delivery: string;

const customer = { name: "Nadia Rahman", email: "nadia@home.test", phone: "01711000000", address: "House 4, Road 2, Dhaka" };

beforeAll(async () => {
  await freshDb();
  t = await newTenant("shop");
  await installModules(t, catalogue, ["shop", "billing", "payments_online", "inventory"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Shop Manager", "Products Manager", "Chief Accountant", "Billing Manager", "Online Payments Manager", "Contacts Manager", "Inventory Manager"].map(id));
  seller = await newUser(t, "sam");
  await setUserRoles(boss, seller.userId, ["Shop Manager", "Billing Manager", "Chief Accountant"].map(id));
  clerk = await newUser(t, "cleo");
  hq = await withTenant(t, rootOutletId);
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
  const unit = (await listUnits(boss)).units[0]!.id;
  const mk = async (sku: string, name: string, price: string, kind: "goods" | "service" = "goods") => (await createProduct(boss, { sku, name, uomId: unit, kind, cost: "10", salePrice: price })).id;
  cake = await mk("CAKE", "Chocolate cake", "800");
  tea = await mk("TEA", "Tea box", "250");
  hidden = await mk("SECRET", "Not for sale", "99");
  delivery = await mk("DELIV", "Delivery", "0", "service");
  await setPublished(boss, cake, true, { headline: "Our best seller", description: "Rich and moist." });
  await setPublished(boss, tea, true);
});
afterAll(closePools);

describe("the shop's rules", () => {
  it("are kept by shop managers, and the shop opens only with a capable seller and an outlet", async () => {
    expect(await publicShop(t)).toBeNull();
    await expect(saveSettings(clerk, { isOpen: false })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveSettings(boss, { isOpen: true })).rejects.toThrow("Choose who web orders are made as");
    await expect(saveSettings(boss, { isOpen: true, sellerId: clerk.userId, outletId: hq })).rejects.toThrow("can't add customers and confirm");
    await expect(saveSettings(boss, { isOpen: true, sellerId: seller.userId, outletId: hq, deliveryFee: "80" })).rejects.toThrow("service product");
    await expect(saveSettings(boss, { isOpen: true, sellerId: seller.userId, outletId: hq, deliveryFee: "80", deliveryProductId: cake })).rejects.toThrow("Service product");
    await saveSettings(boss, { isOpen: true, sellerId: seller.userId, outletId: hq, taxRate: "15", deliveryFee: "80", deliveryProductId: delivery, minOrder: "500", payOnDelivery: true });
    expect(await getSettings(boss)).toMatchObject({ is_open: true, tax_rate: "15.0000", delivery_fee: "80.00", min_order: "500.00" });
    expect(await publicShop(t)).toMatchObject({ tax_rate: "15.0000", pay_on_delivery: true, online_payment: false });
  });

  it("offer only published products, with their words, and never the ones left off", async () => {
    const items = await publicCatalogue(t);
    expect(items.map((i) => i.name)).toEqual(["Chocolate cake", "Tea box"]);
    expect(items[0]).toMatchObject({ headline: "Our best seller", price: "800.0000" });
    expect((await publicCatalogue(t, { q: "tea" })).map((i) => i.name)).toEqual(["Tea box"]);
    expect((await listShopProducts(boss)).find((p) => p.sku === "SECRET")!.published).toBe(false);
    await expect(setPublished(clerk, hidden, true)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("the cart", () => {
  it("is priced from the database: totals in SQL, delivery and VAT added, unknown items dropped", async () => {
    const c = await priceCart(t, [{ productId: cake, qty: 2 }, { productId: tea, qty: 1 }, { productId: hidden, qty: 5 }, { productId: "00000000-0000-0000-0000-000000000000", qty: 1 }]);
    expect(c.lines.map((l) => [l.name, l.qty, l.total])).toEqual([["Chocolate cake", 2, "1600.00"], ["Tea box", 1, "250.00"]]);
    expect(c).toMatchObject({ subtotal: "1850.00", delivery: "80.00" });
    expect(c.tax).toBe("289.50"); // 15% of 1850 and of the 80 delivery: 277.50 + 12.00
    expect(c.total).toBe("2219.50");
    expect(c.problems).toHaveLength(2);
    expect((await priceCart(t, [])).total).toBe("0.00");
  });
});

describe("placing an order", () => {
  it("makes a customer and a confirmed sales order with the delivery fee, for cash on delivery", async () => {
    const r = await placeOrder(t, [{ productId: cake, qty: 2 }], { ...customer, pay: "cash_on_delivery", note: "Ring the bell" });
    expect(r).toMatchObject({ payToken: null, message: null, orderNumber: expect.stringMatching(/^SO-/) });
    const orders = (await listSalesOrders(boss, {})).rows;
    expect(orders[0]).toMatchObject({ status: "confirmed", customer_name: "Nadia Rahman", number: r.orderNumber });
    expect(orders[0]!.total).toBe("1932.00"); // 1600 + 80 delivery = 1680, plus 15% = 252
    expect((await listParties(boss, { q: "nadia" })).rows).toHaveLength(1);
    const web = await listWebOrders(boss);
    expect(web[0]).toMatchObject({ number: r.orderNumber, pay_method: "cash_on_delivery", phone: "01711000000", address: "House 4, Road 2, Dhaka", customer: "Nadia Rahman" });
    await expect(listWebOrders(clerk)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("finds the same customer again by email instead of making another", async () => {
    await placeOrder(t, [{ productId: tea, qty: 3 }], { ...customer, name: "Nadia R.", pay: "cash_on_delivery" });
    expect((await listParties(boss, { q: "nadia" })).rows).toHaveLength(1);
    expect((await listSalesOrders(boss, {})).rows).toHaveLength(2);
  });

  it("refuses an empty cart, a small order, bad details and a payment method that is not on", async () => {
    await expect(placeOrder(t, [], { ...customer, pay: "cash_on_delivery" })).rejects.toThrow("cart is empty");
    await expect(placeOrder(t, [{ productId: tea, qty: 1 }], { ...customer, pay: "cash_on_delivery" })).rejects.toThrow("smallest order is 500.00");
    await expect(placeOrder(t, [{ productId: cake, qty: 1 }], { ...customer, email: "nope", pay: "cash_on_delivery" })).rejects.toBeInstanceOf(UserError);
    await expect(placeOrder(t, [{ productId: cake, qty: 1 }], { ...customer, address: "x", pay: "cash_on_delivery" })).rejects.toBeInstanceOf(UserError);
    await expect(placeOrder(t, [{ productId: cake, qty: 1 }], { ...customer, pay: "online" })).rejects.toThrow("Paying online isn't available");
    await expect(placeOrder(t, [{ productId: hidden, qty: 1 }], { ...customer, pay: "cash_on_delivery" })).rejects.toThrow("no longer for sale");
  });
});

describe("paying online", () => {
  it("invoices the order at once and hands back a payment link; paying settles the invoice and the delivery has nothing left to bill", async () => {
    await saveProvider(boss, { code: "test", enabled: true, mode: "test", journalId: bank, outletId: hq });
    expect((await publicShop(t))!.online_payment).toBe(true);
    const r = await placeOrder(t, [{ productId: cake, qty: 1 }], { ...customer, pay: "online" });
    expect(r.message).toBeNull();
    expect(r.payToken).toMatch(new RegExp(`^${t}\\.`));
    const view = await viewPayLink(r.payToken!);
    expect(view).toMatchObject({ party_name: "Nadia Rahman", residual: "1012.00" }); // 800 + 80 + 15% = 1012
    const { redirectUrl } = await startPayment(r.payToken!, "test", "https://shop.example");
    const ref = decodeURIComponent(redirectUrl.split("/pay/test/")[1]!);
    expect(await finishTestPayment(ref, "done")).toBe(true);
    expect(await viewPayLink(r.payToken!)).toMatchObject({ residual: "0.00" });
    const inv = (await listInvoices(boss, { kinds: ["out_invoice"] })).rows.find((i) => i.ref === r.orderNumber)!;
    expect(inv).toMatchObject({ status: "posted", total: "1012.00" });
  });

  it("is refused when the shop is closed", async () => {
    await saveSettings(boss, { isOpen: false, sellerId: seller.userId, outletId: hq, taxRate: "15", deliveryFee: "80", deliveryProductId: delivery });
    expect(await publicShop(t)).toBeNull();
    await expect(placeOrder(t, [{ productId: cake, qty: 1 }], { ...customer, pay: "cash_on_delivery" })).rejects.toThrow("closed");
  });
});

describe("goods out of stock", () => {
  it("can be sold anyway, or blocked by a setting", async () => {
    const { receiveStock, listLocations } = await import("../modules/inventory/service");
    await saveSettings(boss, { isOpen: true, sellerId: seller.userId, outletId: hq, taxRate: "15", blockOutOfStock: true });
    expect((await publicShop(t))!.block_out_of_stock).toBe(true);
    expect((await publicCatalogue(t)).every((p) => p.in_stock === false)).toBe(true);
    await expect(placeOrder(t, [{ productId: cake, qty: 1 }], { ...customer, pay: "cash_on_delivery" })).rejects.toThrow("out of stock");
    const main = (await listLocations(boss)).find((l) => l.name === "Main stock")!.id;
    await receiveStock(boss, { productId: cake, toLocationId: main, qty: "5", unitCost: "400" });
    expect((await publicCatalogue(t, { ids: [cake] }))[0]!.in_stock).toBe(true);
    await expect(placeOrder(t, [{ productId: cake, qty: 1 }], { ...customer, pay: "cash_on_delivery" })).resolves.toMatchObject({ orderNumber: expect.any(String) });
    await saveSettings(boss, { isOpen: true, sellerId: seller.userId, outletId: hq, taxRate: "15", blockOutOfStock: false });
    await expect(placeOrder(t, [{ productId: tea, qty: 2 }], { ...customer, pay: "cash_on_delivery" })).resolves.toMatchObject({ orderNumber: expect.any(String) });
  });
});
