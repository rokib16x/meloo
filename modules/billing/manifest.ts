import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "billing",
  version: "0.1.0",
  label: "Invoicing",
  category: "Finance",
  application: true,
  depends: ["accounting", "contacts", "catalog"],
  entities: {
    "billing.invoice": { table: "invoice", outletColumn: "outlet_id" },
    "billing.payment": { table: "payment", outletColumn: "outlet_id" },
  },
  appendOnlyTables: ["invoice_allocation", "invoice_line", "payment", "invoice"],
  groups: [
    { key: "billing.reader", label: "Invoicing: Read only", implies: ["accounting.reader", "catalog.user", "contacts.reader"], scopable: true },
    { key: "billing.user", label: "Invoicing: Billing clerk (invoices, bills, payments)", implies: ["billing.reader"], scopable: true },
    { key: "billing.manager", label: "Invoicing: Manager (cancel, un-apply payments)", implies: ["billing.user"], scopable: true },
  ],
  acl: [
    { group: "billing.reader", entity: "billing.invoice", read: true },
    { group: "billing.reader", entity: "billing.payment", read: true },
    // post = turn a draft invoice into a numbered, booked one; pay = register payments and apply them to invoices.
    { group: "billing.user", entity: "billing.invoice", read: true, write: true, create: true, delete: true, actions: ["post"] },
    { group: "billing.user", entity: "billing.payment", read: true, create: true, actions: ["pay"] },
    // cancel = reverse a posted invoice or payment; unapply = undo an allocation.
    { group: "billing.manager", entity: "billing.invoice", read: true, write: true, create: true, delete: true, actions: ["post", "cancel"] },
    { group: "billing.manager", entity: "billing.payment", read: true, create: true, actions: ["pay", "cancel", "unapply"] },
  ],
  menus: [{ key: "billing.root", label: "Invoicing", route: "/billing", groups: ["billing.reader"], sequence: 55 }],
  roles: [
    { name: "Invoicing Reader", groups: ["billing.reader"] },
    { name: "Billing Clerk", groups: ["billing.user"] },
    { name: "Billing Manager", groups: ["billing.manager"] },
  ],
});
