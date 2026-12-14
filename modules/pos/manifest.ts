import { defineModule } from "@/platform/modules/define";

/** The till: registers, cash shifts, fast paid sales with split payments, refunds, and a cash count when the shift closes. */
export default defineModule({
  name: "pos",
  version: "0.2.0",
  label: "Point of sale",
  category: "Sales",
  application: true,
  depends: ["catalog", "contacts"],
  entities: {
    "pos.register": { table: "pos_register", outletColumn: "outlet_id" },
    "pos.session": { table: "pos_session", outletColumn: "outlet_id" },
    "pos.order": { table: "pos_order", outletColumn: "outlet_id" },
    "pos.slide": { table: "pos_slide", shared: true },
  },
  ownedTables: ["pos_register", "pos_display", "pos_cash_move", "pos_slide"],
  // Sales history is never edited or deleted; a mistake is corrected with a refund.
  appendOnlyTables: ["pos_cash_move", "pos_payment", "pos_line", "pos_order", "pos_session"],
  groups: [
    { key: "pos.cashier", label: "Point of sale: Cashier (sell, open and close own shift)", implies: ["catalog.user", "contacts.reader", "base.user"], scopable: true },
    { key: "pos.manager", label: "Point of sale: Manager (all shifts, refunds, discounts, registers)", implies: ["pos.cashier"], scopable: true },
  ],
  acl: [
    { group: "pos.cashier", entity: "pos.register", read: true },
    { group: "pos.cashier", entity: "pos.session", read: true, write: true, create: true },
    { group: "pos.cashier", entity: "pos.order", read: true, create: true },
    // refund = take goods back and repay; discount = price cuts on a line; view_all = see every cashier's shifts.
    { group: "pos.manager", entity: "pos.register", read: true, write: true, create: true },
    { group: "pos.manager", entity: "pos.session", read: true, write: true, create: true, actions: ["close_any"] },
    { group: "pos.manager", entity: "pos.order", read: true, create: true, actions: ["refund", "discount"] },
    { group: "pos.cashier", entity: "pos.slide", read: true },
    { group: "pos.manager", entity: "pos.slide", read: true, write: true, create: true, delete: true },
  ],
  rules: [
    { name: "Cashiers see their own shifts", entity: "pos.session", group: "pos.cashier", predicate: { all: [{ field: "opened_by", op: "eq", value: "$user.id" }] } },
    { name: "Cashiers see their own sales", entity: "pos.order", group: "pos.cashier", predicate: { all: [{ field: "created_by", op: "eq", value: "$user.id" }] } },
    { name: "Managers see all shifts", entity: "pos.session", group: "pos.manager", predicate: { all: [] } },
    { name: "Managers see all sales", entity: "pos.order", group: "pos.manager", predicate: { all: [] } },
  ],
  menus: [{ key: "pos.root", label: "Point of sale", route: "/pos", groups: ["pos.cashier"], sequence: 20 }],
  roles: [
    { name: "Cashier", groups: ["pos.cashier"] },
    { name: "POS Manager", groups: ["pos.manager"] },
  ],
});
