import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

/** The usual taxes and terms, added on install and, for companies that already use invoicing, on upgrade. Safe to run twice. */
async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  for (const [name, rate] of [["No tax", 0], ["VAT 5%", 5], ["VAT 7.5%", 7.5], ["VAT 10%", 10], ["VAT 15%", 15]] as const) {
    await tx.query("INSERT INTO tax (tenant_id, name, rate) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [tenantId, name, rate]);
  }
  for (const [name, days] of [["Immediate", 0], ["Net 7", 7], ["Net 15", 15], ["Net 30", 30], ["Net 60", 60]] as const) {
    await tx.query("INSERT INTO payment_term (tenant_id, name, days) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [tenantId, name, days]);
  }
}

export default defineModule({
  name: "billing",
  version: "0.10.0",
  label: "Invoicing",
  category: "Finance",
  application: true,
  depends: ["accounting", "contacts", "catalog"],
  entities: {
    "billing.invoice": { table: "invoice", outletColumn: "outlet_id" },
    "billing.payment": { table: "payment", outletColumn: "outlet_id" },
    "billing.setup": { table: "tax", shared: true },
  },
  ownedTables: ["analytic_product_model", "payment_send", "payment_draft", "invoice_send", "billing_company", "withholding_category", "invoice_discount_taken", "invoice_due_line", "fx_revaluation", "portal_link", "tax", "tax_member", "payment_term_line", "payment_term", "followup_log", "party_fiscal_position", "fiscal_position_map", "fiscal_position"],
  appendOnlyTables: ["invoice_allocation", "invoice_line", "payment", "invoice"],
  groups: [
    { key: "billing.reader", label: "Invoicing: Read only", implies: ["accounting.reader", "catalog.user", "contacts.reader"], scopable: true },
    { key: "billing.user", label: "Invoicing: Billing clerk (invoices, bills, payments)", implies: ["billing.reader"], scopable: true },
    // A customer signed in to see their own invoices. Holds no permission on invoices themselves: the portal pages read through the customer link.
    { key: "billing.portal", label: "Customer portal (their own invoices only)", implies: ["base.user"] },
    { key: "billing.manager", label: "Invoicing: Manager (cancel, un-apply payments)", implies: ["billing.user"], scopable: true },
  ],
  acl: [
    { group: "billing.reader", entity: "billing.invoice", read: true },
    { group: "billing.reader", entity: "billing.payment", read: true },
    { group: "billing.reader", entity: "billing.setup", read: true },
    { group: "billing.manager", entity: "billing.setup", read: true, write: true, create: true, delete: true },
    // post = turn a draft invoice into a numbered, booked one; pay = register payments and apply them to invoices.
    { group: "billing.user", entity: "billing.invoice", read: true, write: true, create: true, delete: true, actions: ["post"] },
    { group: "billing.user", entity: "billing.payment", read: true, create: true, actions: ["pay"] },
    // cancel = reverse a posted invoice or payment; unapply = undo an allocation.
    { group: "billing.manager", entity: "billing.invoice", read: true, write: true, create: true, delete: true, actions: ["post", "cancel"] },
    { group: "billing.manager", entity: "billing.payment", read: true, create: true, actions: ["pay", "cancel", "unapply"] },
  ],
  menus: [
    { key: "billing.root", label: "Invoicing", route: "/billing", groups: ["billing.reader"], sequence: 55 },
    { key: "billing.portal", label: "My account", route: "/portal", groups: ["billing.portal"], sequence: 5 },
  ],
  roles: [
    { name: "Invoicing Reader", groups: ["billing.reader"] },
    { name: "Billing Clerk", groups: ["billing.user"] },
    { name: "Billing Manager", groups: ["billing.manager"] },
    { name: "Portal Customer", groups: ["billing.portal"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
  async upgrade({ tx, tenantId }, fromVersion) {
    if (fromVersion === "0.1.0") await seedDefaults(tx, tenantId);
  },
});
