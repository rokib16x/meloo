import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "purchase",
  version: "0.3.0",
  label: "Purchasing",
  category: "Operations",
  application: true,
  depends: ["contacts", "catalog"], // a buyer must be able to see suppliers and products
  entities: { "purchase.order": { table: "purchase_order", outletColumn: "outlet_id" }, "purchase.vendorprice": { table: "vendor_price", shared: true }, "purchase.rfq": { table: "rfq", shared: true } },
  ownedTables: ["rfq_quote", "rfq_supplier", "rfq_line", "rfq", "vendor_price"],
  // Orders are business records: once any exist, uninstalling is refused (disable instead).
  appendOnlyTables: ["purchase_line", "purchase_order"],
  groups: [
    { key: "purchase.reader", label: "Purchasing: Read only", implies: ["catalog.user", "contacts.reader", "base.user"], scopable: true },
    // Not implied by or implying the reader group: reader has an "all orders" rule, and group rules are OR-ed.
    { key: "purchase.user", label: "Purchasing: Buyer (own orders)", implies: ["catalog.user", "contacts.reader", "base.user"], scopable: true },
    { key: "purchase.manager", label: "Purchasing: Manager (all orders, confirm, cancel)", implies: ["purchase.user"], scopable: true },
  ],
  acl: [
    { group: "purchase.reader", entity: "purchase.order", read: true },
    { group: "purchase.reader", entity: "purchase.vendorprice", read: true },
    { group: "purchase.reader", entity: "purchase.rfq", read: true },
    { group: "purchase.user", entity: "purchase.rfq", read: true, write: true, create: true },
    { group: "purchase.manager", entity: "purchase.vendorprice", read: true, write: true, create: true, delete: true },
    { group: "purchase.user", entity: "purchase.order", read: true, write: true, create: true, delete: true },
    // confirm = commit the company to the order; cancel = withdraw a confirmed one.
    { group: "purchase.manager", entity: "purchase.order", read: true, write: true, create: true, delete: true, actions: ["confirm", "cancel"] },
  ],
  rules: [
    { name: "Buyers see their own orders", entity: "purchase.order", group: "purchase.user", predicate: { all: [{ field: "created_by", op: "eq", value: "$user.id" }] } },
    // The manager inherits the buyer rule, and group rules are OR-ed, so managers need an explicit "all rows" rule.
    { name: "Managers see all orders", entity: "purchase.order", group: "purchase.manager", predicate: { all: [] } },
    { name: "Readers see all orders", entity: "purchase.order", group: "purchase.reader", predicate: { all: [] }, appliesTo: ["read"] },
  ],
  menus: [{ key: "purchase.root", label: "Purchasing", route: "/purchase", groups: ["purchase.reader"], sequence: 50 }],
  roles: [
    { name: "Purchasing Reader", groups: ["purchase.reader"] },
    { name: "Buyer", groups: ["purchase.user"] },
    { name: "Purchasing Manager", groups: ["purchase.manager"] },
  ],
});
