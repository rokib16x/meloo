// Local development data only. Creates a demo company with sample users so you can sign in.
// Refuses to run in production. The password below is a throwaway dev value, not a secret.
import { catalogue } from "../modules";
import { closePools } from "../src/platform/db/pool";
import { withAdmin } from "../src/platform/db/tx";
import { setPassword } from "../src/platform/auth/session";
import { installModules } from "../src/platform/modules/installer";
import { createOutlet, rootOutletId } from "../src/platform/org/outlets";
import { withTenant } from "../src/platform/db/tx";
import { acceptQuote, addCost, createProject, saveQuote, sendQuote, setPhaseProgress } from "../modules/interior/service";
import { createRule } from "../modules/approvals/service";
import { checkout, createRegister, openSession } from "../modules/pos/service";
import { applyPricePush, createGroup, createPricePush, setGroupMembers, setOutletTerms } from "../modules/chain/service";
import { addBarcode, createPriceList, setPrice } from "../modules/retail/service";
import { createPrescription, setSchedule } from "../modules/pharmacy/service";
import { addModifier, attachGroup, createModifierGroup, createTable, saveRecipe, setStation } from "../modules/restaurant/service";
import { assignRole, createUser, findTenantId, provisionTenant } from "../src/platform/tenants";
import { createParty } from "../modules/contacts/service";
import { createCategory, createProduct, listUnits } from "../modules/catalog/service";
import { listLocations, receiveStock } from "../modules/inventory/service";
import { confirmPurchaseOrder, savePurchaseOrder } from "../modules/purchase/service";
import { confirmSalesOrder, saveSalesOrder } from "../modules/sales/service";
import { convertLead, createLead, listStages, moveStage } from "../modules/crm/service";
import { createAllocation, createEmployee, listLeaveTypes, saveDepartment } from "../modules/hr/service";
import { createProject as createWorkProject, createTask, listStages as taskStages, logTime, moveTask as moveProjectTask } from "../modules/projects/service";
import * as acc from "../modules/accounting/service";

import { DEV_PASSWORD } from "../src/platform/dev-demo";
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
  // Companies with confirmed documents and posted entries cannot be deleted row by row (that is the point of the ledger).
  if (tenantId) throw new Error('The demo company already exists. Start clean with: npm run db:reset && npm run db:migrate && npm run seed:dev');
  tenantId = await provisionTenant(catalogue, { name: "Demo Co", slug: SLUG });
  await installModules(tenantId, catalogue, ["notes", "contacts", "catalog", "inventory", "purchase", "sales", "accounting", "billing", "pack_coldchain", "pos", "restaurant", "retail", "pharmacy", "chain", "interior", "approvals", "crm", "projects", "hr", "expenses", "helpdesk", "manufacturing", "subscriptions", "recruitment", "documents", "knowledge", "quality", "payroll", "planning", "calendar", "surveys", "marketing", "events", "maintenance", "sign", "website", "payments_online", "dashboards", "appointments", "todo", "discuss", "mail_gateway", "shop"]);

  // A small tree to try outlet-scoped roles on: Company > Dhaka > (Gulshan, Dhanmondi), Company > Chattogram > Agrabad.
  const root = await withTenant(tenantId, rootOutletId);
  const actor = { tenantId, userId: "" };
  const owner = await createUser(tenantId, { email: "owner@demo.test", name: "Olive Owner" });
  await setPassword(tenantId, owner, DEV_PASSWORD);
  await assignRole(tenantId, owner, "Owner");
  actor.userId = owner;
  const dhaka = await createOutlet(actor, { parentId: root, kind: "region", name: "Dhaka" });
  const gulshan = await createOutlet(actor, { parentId: dhaka, kind: "outlet", name: "Gulshan", code: "GUL" });
  const dhanmondi = await createOutlet(actor, { parentId: dhaka, kind: "outlet", name: "Dhanmondi", code: "DHA" });
  const ctg = await createOutlet(actor, { parentId: root, kind: "region", name: "Chattogram" });
  const agrabad = await createOutlet(actor, { parentId: ctg, kind: "outlet", name: "Agrabad", code: "AGR" });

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
  await assignRole(tenantId, owner, "CRM Manager");
  await assignRole(tenantId, owner, "Project Manager");
  await assignRole(tenantId, owner, "Deliverer");
  await assignRole(tenantId, owner, "Chief Accountant");
  await assignRole(tenantId, owner, "Billing Manager");
  await assignRole(tenantId, owner, "Cold Chain Manager");
  await assignRole(tenantId, owner, "POS Manager (stock)");
  await assignRole(tenantId, owner, "Restaurant Manager (stock)");
  await assignRole(tenantId, owner, "Retail Manager");
  await assignRole(tenantId, owner, "Pharmacist (counter)");
  await assignRole(tenantId, owner, "Chain Manager");
  await assignRole(tenantId, owner, "Projects Manager");
  await assignRole(tenantId, owner, "HR Officer");
  await assignRole(tenantId, owner, "Approvals Manager");
  for (const r of ["Expenses Officer", "Helpdesk Manager", "Manufacturing Manager", "Subscriptions Manager", "Recruitment Manager", "Documents Manager", "Knowledge Manager", "Quality Manager", "Payroll Manager", "Planner", "Calendar Manager", "Surveys Manager", "Marketing Manager", "Events Manager", "Maintenance Manager", "Sign Manager", "Website Manager", "Online Payments Manager", "Dashboards Manager", "Appointments Manager", "Inbound Mail Manager", "Shop Manager"]) await assignRole(tenantId, owner, r);
  for (const p of [
    { name: "Star Kebab House", isCustomer: true, phone: "+8801711000001", city: "Dhaka", taxId: "1001" },
    { name: "Burger Barn", isCustomer: true, phone: "+8801711000002", city: "Chattogram" },
    { name: "Frost Imports Ltd", isSupplier: true, email: "sales@frost.example", city: "Dhaka", taxId: "2001" },
  ]) await createParty(actor, p);
  await createRegister(actor, { outletId: root, name: "Counter 1", defaultTaxRate: "15" });
  const units = Object.fromEntries((await listUnits(actor)).units.map((u) => [u.name, u.id]));
  const frozen = await createCategory(actor, "Frozen");
  const fries = await createProduct(actor, { sku: "FRY-25", name: "Crinkle Fries 2.5kg", uomId: units.kg!, categoryId: frozen.id, salePrice: "1250", cost: "980", tracking: "lot_expiry" });
  const wings = await createProduct(actor, { sku: "WNG-1", name: "Chicken Wings 1kg", uomId: units.kg!, categoryId: frozen.id, salePrice: "480", cost: "390", tracking: "lot_expiry" });
  await createProduct(actor, { sku: "DEL-1", name: "Delivery charge", uomId: units.pcs!, kind: "service", salePrice: "100" });

  // A small menu: a wings basket made from stock, a drink for the bar, sauce choices, four tables.
  const basket = await createProduct(actor, { sku: "BSK-1", name: "Wings basket", uomId: units.pcs!, kind: "service", salePrice: "450" });
  const cola = await createProduct(actor, { sku: "COL-1", name: "Cola", uomId: units.pcs!, kind: "service", salePrice: "80" });
  await saveRecipe(actor, { productId: basket.id, lines: [{ productId: wings.id, qty: "0.25" }, { productId: fries.id, qty: "0.2" }] });
  await setStation(actor, cola.id, "bar");
  const sauce = await createModifierGroup(actor, { name: "Sauce", minSelect: 1, maxSelect: 1 });
  await addModifier(actor, { groupId: sauce.id, name: "BBQ" });
  await addModifier(actor, { groupId: sauce.id, name: "Hot", extraPrice: "10" });
  await attachGroup(actor, basket.id, sauce.id);
  for (const n of ["T1", "T2", "T3", "T4"]) await createTable(actor, { outletId: root, name: n, seats: 4 });

  const main = (await listLocations(actor)).find((l) => l.name === "Main stock")!;
  const prods = await import("../modules/catalog/service").then((m) => m.listProducts(actor, { pageSize: 50 }));
  const sku = (k: string) => prods.rows.find((p) => p.sku === k)!.id;
  const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
  await receiveStock(actor, { productId: sku("FRY-25"), toLocationId: main.id, qty: "200", lotCode: "FR-2610", expiryDate: day(120), unitCost: "980" });
  await receiveStock(actor, { productId: sku("FRY-25"), toLocationId: main.id, qty: "80", lotCode: "FR-2608", expiryDate: day(20), unitCost: "940" });

  // A chain: two franchised outlets, one franchisee outlet in Chattogram, a draft price change, and some sales to report on.
  const franchiseeA = await createParty(actor, { name: "Rahman Foods", isCustomer: true });
  const franchiseeB = await createParty(actor, { name: "Ctg Eats", isCustomer: true });
  const boss = { tenantId, userId: owner };
  await setOutletTerms(boss, { outletId: gulshan, ownership: "franchise", franchiseeId: franchiseeA.id, royaltyPct: "5", marketingPct: "2" });
  await setOutletTerms(boss, { outletId: dhanmondi, ownership: "franchise", franchiseeId: franchiseeA.id, royaltyPct: "5", marketingPct: "2" });
  await setOutletTerms(boss, { outletId: agrabad, ownership: "franchise", franchiseeId: franchiseeB.id, royaltyPct: "4", marketingPct: "1" });
  const partners = await createGroup(boss, { name: "Franchise partners" });
  await setGroupMembers(boss, partners.id, [gulshan, dhanmondi, agrabad]);
  const basketItem = sku("BSK-1");
  await applyPricePush(boss, (await createPricePush(boss, { name: "Wings basket in Dhaka", effectiveFrom: new Date().toISOString().slice(0, 10), outletIds: [gulshan, dhanmondi], lines: [{ productId: basketItem, price: "480" }] })).id);
  await createPricePush(boss, { name: "Winter prices (draft)", effectiveFrom: day(7), groupIds: [partners.id], lines: [{ productId: basketItem, price: "500" }] });
  for (const [outlet, name, orders] of [[gulshan, "Gulshan till", 6], [dhanmondi, "Dhanmondi till", 4], [agrabad, "Agrabad till", 5]] as const) {
    const reg = await createRegister(boss, { outletId: outlet, name, defaultTaxRate: "15" });
    const shift = await openSession(boss, { registerId: reg.id, openingCash: "0" });
    for (let i = 0; i < orders; i++) await checkout(boss, { sessionId: shift.id, lines: [{ productId: basketItem, qty: String(1 + (i % 3)) }], payments: [{ method: "cash", amount: "5000" }] });
  }

  // An interior project: accepted quotation in three phases, a first phase finished, and some site costs.
  const home = await createParty(actor, { name: "Nadia Karim", isCustomer: true, phone: "+8801711000077", city: "Dhaka" });
  const proj = await createProject(boss, { outletId: root, name: "Banani duplex fit-out", clientId: home.id, siteAddress: "House 14, Road 7, Banani", startOn: day(-20) });
  const qt = await saveQuote(boss, {
    projectId: proj.id, discountPct: "5", taxRate: "15", validUntil: day(30),
    phases: [
      { name: "Design and approvals", days: 14, lines: [{ description: "Concept and 3D drawings", unit: "lot", qty: "1", unitPrice: "60000", unitCost: "25000" }] },
      { name: "Civil and electrical", days: 30, lines: [{ description: "Partition and false ceiling", unit: "sqm", qty: "120", unitPrice: "1800", unitCost: "1100" }, { description: "Electrical rewiring", unit: "lot", qty: "1", unitPrice: "90000", unitCost: "55000" }] },
      { name: "Carpentry and finishing", days: 45, lines: [{ description: "Wardrobes and kitchen cabinets", unit: "lot", qty: "1", unitPrice: "350000", unitCost: "230000" }, { description: "Painting", unit: "sqm", qty: "300", unitPrice: "250", unitCost: "140" }] },
    ],
  });
  await sendQuote(boss, qt.id);
  const accepted = await acceptQuote(boss, { quoteId: qt.id, startOn: day(-20), installments: [{ label: "Advance", pct: "30", trigger: "acceptance" }, { label: "After civil works", pct: "40", trigger: "phase_done", phaseSeq: 2 }, { label: "At handover", pct: "30", trigger: "handover" }] });
  await setPhaseProgress(boss, accepted.phases[0]!.id, 100);
  await setPhaseProgress(boss, accepted.phases[1]!.id, 45);
  await addCost(boss, { projectId: proj.id, phaseId: accepted.phases[0]!.id, costDate: day(-12), kind: "other", description: "Survey and drawing prints", amount: "9500", paidVia: "cash" });
  await addCost(boss, { projectId: proj.id, phaseId: accepted.phases[1]!.id, costDate: day(-5), kind: "material", description: "Gypsum boards and channels", amount: "84000", paidVia: "bank" });
  await addCost(boss, { projectId: proj.id, phaseId: accepted.phases[1]!.id, costDate: day(-2), kind: "labour", description: "Carpenters and electricians, week 2", amount: "46000", paidVia: "cash" });
  const lead = await createProject(boss, { outletId: root, name: "Dhanmondi cafe", clientId: home.id });
  await sendQuote(boss, (await saveQuote(boss, { projectId: lead.id, taxRate: "15", phases: [{ name: "Fit-out", lines: [{ description: "Counter and seating", qty: "1", unitPrice: "420000", unitCost: "290000" }] }] })).id);

  // Retail and pharmacy: a price list with a quantity break, a carton barcode, medicines in batches, and one prescription.
  const everyday = await createPriceList(actor, { name: "Everyday", isDefault: true });
  await setPrice(actor, { listId: everyday.id, productId: sku("WNG-1"), minQty: "10", price: "440" });
  await addBarcode(actor, { productId: sku("WNG-1"), code: "WNG-CARTON-10", packQty: "10", label: "Carton of 10" });
  const med = async (code: string, name: string, price: string) => (await createProduct(actor, { sku: code, name, uomId: units.pcs!, salePrice: price, cost: "6", tracking: "lot_expiry" })).id;
  const para = await med("PCM-500", "Paracetamol 500mg", "8");
  const amox = await med("AMX-500", "Amoxicillin 500mg", "25");
  await receiveStock(actor, { productId: para, toLocationId: main.id, qty: "300", lotCode: "PCM-A1", expiryDate: day(400), unitCost: "6" });
  await receiveStock(actor, { productId: amox, toLocationId: main.id, qty: "60", lotCode: "AMX-A1", expiryDate: day(25), unitCost: "14" });
  await receiveStock(actor, { productId: amox, toLocationId: main.id, qty: "120", lotCode: "AMX-A2", expiryDate: day(300), unitCost: "14" });
  await setSchedule(actor, { productId: amox, schedule: "rx", genericName: "Amoxicillin", strength: "500 mg", form: "capsule" });
  const patient = await createParty(actor, { name: "Pat Patient", isCustomer: true, phone: "+8801711000099" });
  await createPrescription({ tenantId, userId: owner }, { outletId: root, patientId: patient.id, prescriberName: "Dr Rao", prescriberReg: "BMDC-1234", issuedOn: new Date().toISOString().slice(0, 10), validDays: 30, lines: [{ productId: amox, qty: "21", directions: "1 capsule 3 times a day for 7 days" }] });
  await receiveStock(actor, { productId: sku("WNG-1"), toLocationId: main.id, qty: "150.5", lotCode: "WN-2609", expiryDate: day(45), unitCost: "390" });

  const supplier = (await import("../modules/contacts/service").then((m) => m.listParties(actor, { role: "supplier" }))).rows[0]!;
  const po = await savePurchaseOrder(actor, { outletId: root, supplierId: supplier.id, expectedDate: day(7), lines: [{ productId: sku("FRY-25"), qty: "100", unitCost: "960", taxRate: "15" }, { productId: sku("WNG-1"), qty: "50", unitCost: "380", taxRate: "15" }] });
  await confirmPurchaseOrder(actor, po.id);
  await savePurchaseOrder(actor, { outletId: root, supplierId: supplier.id, lines: [{ productId: sku("WNG-1"), qty: "20", unitCost: "385" }] });

  const buyer = (await import("../modules/contacts/service").then((m) => m.listParties(actor, { role: "customer" }))).rows[0]!;
  const so = await saveSalesOrder(actor, { outletId: root, customerId: buyer.id, validUntil: day(14), lines: [{ productId: sku("FRY-25"), qty: "20", unitPrice: "1250", taxRate: "15" }, { productId: sku("DEL-1"), qty: "1", unitPrice: "100" }] });
  await confirmSalesOrder(actor, so.id);
  const ops = await saveDepartment(actor, { name: "Operations" });
  const boss0 = await createEmployee(actor, { name: "Olive Owner", userId: actor.userId, departmentId: ops.id, hireDate: "2023-01-01" });
  const staffA = await createEmployee(actor, { name: "Rafi Ahmed", departmentId: ops.id, managerId: boss0.id, workEmail: "rafi@demo.test", hireDate: "2024-06-01" });
  await createEmployee(actor, { name: "Nusrat Jahan", departmentId: ops.id, managerId: boss0.id, workEmail: "nusrat@demo.test", hireDate: "2025-02-15" });
  const annual = (await listLeaveTypes(actor)).find((x) => x.name === "Annual leave")!;
  await createAllocation(actor, { employeeId: staffA.id, typeId: annual.id, days: 18, validFrom: `${new Date().getUTCFullYear()}-01-01`, validTo: `${new Date().getUTCFullYear()}-12-31` });
  const pstages = await taskStages(actor);
  const prj = await createWorkProject(actor, { name: "Restaurant POS rollout", customerId: buyer.id, billable: true, hourlyRate: "2000", allocatedHours: "80", startDate: day(-10) });
  const t1 = await createTask(actor, { projectId: prj.id, title: "Set up menu and prices", plannedHours: "16", priority: 2, deadline: day(3) });
  const t2 = await createTask(actor, { projectId: prj.id, title: "Train the staff", plannedHours: "12", deadline: day(10) });
  await moveProjectTask(actor, t1.id, pstages[1]!.id);
  void t2;
  await logTime(actor, { projectId: prj.id, taskId: t1.id, workDate: day(-2), hours: "6", description: "Menu import" });
  await logTime(actor, { projectId: prj.id, taskId: t1.id, workDate: day(-1), hours: "4.5", description: "Price review" });
  const stages = await listStages(actor);
  await createLead(actor, { name: "Green Valley Grocers", companyName: "Green Valley Grocers", email: "buyer@greenvalley.example", expectedRevenue: "180000", source: "website", expectedClose: day(30) });
  const deal = await createLead(actor, { name: "Burger Barn weekly supply", kind: "opportunity", contactName: "Burger Barn", expectedRevenue: "420000", priority: 2, expectedClose: day(14), source: "referral" });
  await moveStage(actor, deal.id, stages[2]!.id);
  await convertLead(actor, (await createLead(actor, { name: "Hotel Lakeview kitchen order", companyName: "Hotel Lakeview", expectedRevenue: "260000", expectedClose: day(45), source: "event" })).id);
  await saveSalesOrder(actor, { outletId: root, customerId: buyer.id, validUntil: day(7), lines: [{ productId: sku("WNG-1"), qty: "10", unitPrice: "480", discountPct: "5", taxRate: "15" }] });

  // Books: three business lines and a few entries so the reports are not empty.
  const ac = Object.fromEntries((await acc.listAccounts(actor)).map((a) => [a.code, a.id]));
  const gen = (await acc.listJournals(actor)).find((j) => j.code === "GEN")!.id;
  const dimId = (await acc.listDimensions(actor)).find((d) => d.key === "business_line")!.id;
  const bl: Record<string, string> = Object.fromEntries((await acc.listDimensions(actor)).find((d) => d.key === "business_line")!.values.map((v) => [v.code, v.id]));
  const tag = (code: string) => ({ [dimId]: bl[code]! });
  const post = (date: string, lines: { a: string; d?: string; c?: string; t?: string }[]) =>
    acc.saveDraftMove(actor, { journalId: gen, outletId: root, date, lines: lines.map((l) => ({ accountId: ac[l.a]!, debit: l.d ?? "0", credit: l.c ?? "0", tags: l.t ? tag(l.t) : undefined })) }).then((m) => acc.postMove(actor, m.id));
  const y = new Date().getFullYear();
  await post(`${y}-01-02`, [{ a: "1010", d: "5000000" }, { a: "3000", c: "5000000" }]);
  await post(`${y}-02-10`, [{ a: "1010", d: "575000" }, { a: "4000", c: "500000", t: "TRD" }, { a: "2100", c: "75000" }]);
  await post(`${y}-02-11`, [{ a: "5000", d: "390000", t: "TRD" }, { a: "1200", c: "390000" }]);
  await post(`${y}-02-15`, [{ a: "1010", d: "180000" }, { a: "4100", c: "180000", t: "CLD" }]);
  await post(`${y}-02-20`, [{ a: "5500", d: "60000", t: "CLD" }, { a: "1010", c: "60000" }]);
  await post(`${y}-02-25`, [{ a: "1010", d: "90000" }, { a: "4200", c: "90000", t: "TRN" }]);
  await post(`${y}-02-26`, [{ a: "5200", d: "30000", t: "TRN" }, { a: "5300", d: "20000", t: "TRN" }, { a: "1010", c: "50000" }]);

  // Approvals: big purchase orders need a second person. Carol (a second accountant) can approve what Olive asks for.
  await assignRole(tenantId, (await withTenant(tenantId, async (tx) => (await tx.query("SELECT id FROM app_user WHERE email = 'manager@demo.test'")).rows[0].id as string)), "Chief Accountant");
  await createRule({ tenantId, userId: owner }, { name: "Large purchase orders", guard: "purchase.order:confirm", minAmount: "100000", approverGroup: "accounting.manager" });

  console.log(`Demo company "${SLUG}" ready. Sign in as owner@demo.test, ${USERS.map((u) => u.email).join(", ")}.`);
  console.log("Password for all of them: see DEV_PASSWORD in scripts/seed-dev.ts");
}

try {
  await main();
} finally {
  await closePools();
}
