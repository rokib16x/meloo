import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "sales",
  version: "0.5.0",
  label: "Sales",
  category: "Sales",
  application: true,
  depends: ["contacts", "catalog"],
  entities: { "sales.order": { table: "sales_order", outletColumn: "outlet_id" }, "sales.template": { table: "sales_template", shared: true } },
  ownedTables: ["sales_commission_member", "sales_commission_plan", "sales_target", "sales_credit", "sales_setting", "sales_line_label", "quote_share", "sales_template"],
  appendOnlyTables: ["sales_line", "sales_order"],
  groups: [
    { key: "sales.reader", label: "Sales: Read only", implies: ["catalog.user", "contacts.reader", "base.user"], scopable: true },
    // "Own" and "all" ladders are kept apart (see CLAUDE.md): the salesperson group does not imply the reader group.
    { key: "sales.user", label: "Sales: Salesperson (own quotes and orders)", implies: ["catalog.user", "contacts.reader", "base.user"], scopable: true },
    { key: "sales.manager", label: "Sales: Manager (all orders, discounts, cancel)", implies: ["sales.user"], scopable: true },
  ],
  acl: [
    { group: "sales.reader", entity: "sales.order", read: true },
    { group: "sales.reader", entity: "sales.template", read: true },
    { group: "sales.user", entity: "sales.template", read: true, create: true, write: true },
    { group: "sales.manager", entity: "sales.template", read: true, create: true, write: true, delete: true },
    { group: "sales.user", entity: "sales.order", read: true, write: true, create: true, delete: true, actions: ["confirm"] },
    // discount = give a discount on a line; cancel = withdraw a confirmed order.
    { group: "sales.manager", entity: "sales.order", read: true, write: true, create: true, delete: true, actions: ["confirm", "cancel", "discount", "credit", "targets", "commissions"] },
  ],
  rules: [
    { name: "Salespeople see their own orders", entity: "sales.order", group: "sales.user", predicate: { all: [{ field: "created_by", op: "eq", value: "$user.id" }] } },
    { name: "Managers see all orders", entity: "sales.order", group: "sales.manager", predicate: { all: [] } },
    { name: "Readers see all orders", entity: "sales.order", group: "sales.reader", predicate: { all: [] }, appliesTo: ["read"] },
  ],
  menus: [{ key: "sales.root", label: "Sales", route: "/sales", groups: ["sales.reader", "sales.user"], sequence: 25 }],
  roles: [
    { name: "Sales Reader", groups: ["sales.reader"] },
    { name: "Salesperson", groups: ["sales.user"] },
    { name: "Sales Manager", groups: ["sales.manager"] },
  ],
});
