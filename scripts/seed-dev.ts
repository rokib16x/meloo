// Local development data only. Creates a demo company with sample users so you can sign in.
// Refuses to run in production. The password below is a throwaway dev value, not a secret.
import { catalogue } from "../modules";
import { closePools } from "../src/platform/db/pool";
import { withAdmin } from "../src/platform/db/tx";
import { setPassword } from "../src/platform/auth/session";
import { installModules } from "../src/platform/modules/installer";
import { createOutlet, rootOutletId } from "../src/platform/org/outlets";
import { withTenant } from "../src/platform/db/tx";
import { assignRole, createUser, findTenantId, provisionTenant } from "../src/platform/tenants";
import { createParty } from "../modules/contacts/service";
import { createCategory, createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock } from "../modules/inventory/service";
import { confirmPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { confirmSalesOrder, saveSalesOrder } from "../modules/sales/service";

const DEV_PASSWORD = "meloo-dev-password";
const SLUG = "demo";

const USERS = [
  { email: "manager@demo.test", name: "Carol Manager", role: "Notes Manager" },
  { email: "member@demo.test", name: "Alice Member", role: "Notes Member" },
  { email: "trader@demo.test", name: "Tariq Trader", role: "Contacts Staff" },
  { email: "nobody@demo.test", name: "Erin Newcomer", role: null },
];

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("seed-dev must not run in production");
  let tenantId = await findTenantId(SLUG);
  if (tenantId) await withAdmin((tx) => tx.query("DELETE FROM tenant WHERE id = $1", [tenantId]));
  tenantId = await provisionTenant(catalogue, { name: "Demo Co", slug: SLUG });
  await installModules(tenantId, catalogue, ["notes", "contacts", "catalog", "inventory", "purchase", "sales"]);

  // A small tree to try outlet-scoped roles on: Company > Dhaka > (Gulshan, Dhanmondi), Company > Chattogram > Agrabad.
  const root = await withTenant(tenantId, rootOutletId);
  const actor = { tenantId, userId: "" };
  const owner = await createUser(tenantId, { email: "owner@demo.test", name: "Olive Owner" });
  await setPassword(tenantId, owner, DEV_PASSWORD);
  await assignRole(tenantId, owner, "Owner");
  actor.userId = owner;
  const dhaka = await createOutlet(actor, { parentId: root, kind: "region", name: "Dhaka" });
  await createOutlet(actor, { parentId: dhaka, kind: "outlet", name: "Gulshan", code: "GUL" });
  await createOutlet(actor, { parentId: dhaka, kind: "outlet", name: "Dhanmondi", code: "DHA" });
  const ctg = await createOutlet(actor, { parentId: root, kind: "region", name: "Chattogram" });
  await createOutlet(actor, { parentId: ctg, kind: "outlet", name: "Agrabad", code: "AGR" });

  for (const u of USERS) {
    const id = await createUser(tenantId, { email: u.email, name: u.name });
    await setPassword(tenantId, id, DEV_PASSWORD);
    if (u.role) await assignRole(tenantId, id, u.role);
  }
  // Sample contacts and products so the screens are not empty. The owner holds no contacts/products role,
  // so give them temporary rights through a role just for seeding.
  await assignRole(tenantId, owner, "Contacts Manager");
  await assignRole(tenantId, owner, "Products Manager");
  await assignRole(tenantId, owner, "Inventory Manager");
  await assignRole(tenantId, owner, "Purchasing Manager");
  await assignRole(tenantId, owner, "Goods Receiver");
  await assignRole(tenantId, owner, "Sales Manager");
  await assignRole(tenantId, owner, "Deliverer");
  for (const p of [
    { name: "Star Kebab House", isCustomer: true, phone: "+8801711000001", city: "Dhaka", taxId: "1001" },
    { name: "Burger Barn", isCustomer: true, phone: "+8801711000002", city: "Chattogram" },
    { name: "Frost Imports Ltd", isSupplier: true, email: "sales@frost.example", city: "Dhaka", taxId: "2001" },
  ]) await createParty(actor, p);
  const units = Object.fromEntries((await listUnits(actor)).units.map((u) => [u.name, u.id]));
  const frozen = await createCategory(actor, "Frozen");
  await createProduct(actor, { sku: "FRY-25", name: "Crinkle Fries 2.5kg", uomId: units.kg!, categoryId: frozen.id, salePrice: "1250", cost: "980", tracking: "lot_expiry" });
  await createProduct(actor, { sku: "WNG-1", name: "Chicken Wings 1kg", uomId: units.kg!, categoryId: frozen.id, salePrice: "480", cost: "390", tracking: "lot_expiry" });
  await createProduct(actor, { sku: "DEL-1", name: "Delivery charge", uomId: units.pcs!, kind: "service", salePrice: "100" });

  const main = (await listLocations(actor)).find((l) => l.name === "Main stock")!;
  const prods = await import("../modules/catalog/service").then((m) => m.listProducts(actor, { pageSize: 50 }));
  const sku = (k: string) => prods.rows.find((p) => p.sku === k)!.id;
  const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
  await receiveStock(actor, { productId: sku("FRY-25"), toLocationId: main.id, qty: "200", lotCode: "FR-2610", expiryDate: day(120), unitCost: "980" });
  await receiveStock(actor, { productId: sku("FRY-25"), toLocationId: main.id, qty: "80", lotCode: "FR-2608", expiryDate: day(20), unitCost: "940" });
  await receiveStock(actor, { productId: sku("WNG-1"), toLocationId: main.id, qty: "150.5", lotCode: "WN-2609", expiryDate: day(45), unitCost: "390" });

  const supplier = (await import("../modules/contacts/service").then((m) => m.listParties(actor, { role: "supplier" }))).rows[0]!;
  const po = await savePurchaseOrder(actor, { outletId: root, supplierId: supplier.id, expectedDate: day(7), lines: [{ productId: sku("FRY-25"), qty: "100", unitCost: "960", taxRate: "15" }, { productId: sku("WNG-1"), qty: "50", unitCost: "380", taxRate: "15" }] });
  await confirmPurchaseOrder(actor, po.id);
  await savePurchaseOrder(actor, { outletId: root, supplierId: supplier.id, lines: [{ productId: sku("WNG-1"), qty: "20", unitCost: "385" }] });

  const buyer = (await import("../modules/contacts/service").then((m) => m.listParties(actor, { role: "customer" }))).rows[0]!;
  const so = await saveSalesOrder(actor, { outletId: root, customerId: buyer.id, validUntil: day(14), lines: [{ productId: sku("FRY-25"), qty: "20", unitPrice: "1250", taxRate: "15" }, { productId: sku("DEL-1"), qty: "1", unitPrice: "100" }] });
  await confirmSalesOrder(actor, so.id);
  await saveSalesOrder(actor, { outletId: root, customerId: buyer.id, validUntil: day(7), lines: [{ productId: sku("WNG-1"), qty: "10", unitPrice: "480", discountPct: "5", taxRate: "15" }] });

  console.log(`Demo company "${SLUG}" ready. Sign in as owner@demo.test, ${USERS.map((u) => u.email).join(", ")}.`);
  console.log("Password for all of them: see DEV_PASSWORD in scripts/seed-dev.ts");
}

try {
  await main();
} finally {
  await closePools();
}
