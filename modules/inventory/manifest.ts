import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "inventory",
  version: "0.6.0",
  label: "Inventory",
  category: "Operations",
  application: true,
  depends: ["catalog", "contacts"],
  entities: {
    "inventory.location": { table: "location", outletColumn: "outlet_id" },
    "inventory.move": { table: "stock_move", outletColumn: "outlet_id" },
    "inventory.balance": { table: "stock_balance", outletColumn: "outlet_id" },
    "inventory.lot": { table: "lot", shared: true },
    "inventory.value": { table: "stock_value", shared: true },
    "inventory.reorder": { table: "reorder_point", shared: true },
    "inventory.count": { table: "count_session", outletColumn: "outlet_id" },
    "inventory.putaway": { table: "putaway_rule", shared: true },
  },
  ownedTables: ["putaway_rule", "count_line", "count_session", "lot", "location", "reorder_point"],
  // Ledger tables: once they hold rows, uninstalling is refused and the app should be disabled instead.
  appendOnlyTables: ["stock_move", "stock_balance", "stock_value", "stock_revaluation"],
  groups: [
    { key: "inventory.reader", label: "Inventory: Read only", implies: ["catalog.user"], scopable: true },
    { key: "inventory.user", label: "Inventory: Storekeeper (receive, move, issue)", implies: ["inventory.reader"], scopable: true },
    { key: "inventory.manager", label: "Inventory: Manager (adjust, reverse, locations, costs)", implies: ["inventory.user"], scopable: true },
  ],
  acl: [
    { group: "inventory.reader", entity: "inventory.location", read: true },
    { group: "inventory.reader", entity: "inventory.lot", read: true },
    { group: "inventory.reader", entity: "inventory.balance", read: true },
    { group: "inventory.reader", entity: "inventory.reorder", read: true },
    { group: "inventory.reader", entity: "inventory.count", read: true },
    { group: "inventory.reader", entity: "inventory.putaway", read: true },
    { group: "inventory.manager", entity: "inventory.putaway", read: true, create: true, write: true, delete: true },
    // Storekeepers make sheets and enter counts; applying the difference needs the manager's "adjust" action.
    { group: "inventory.user", entity: "inventory.count", read: true, create: true, write: true },
    { group: "inventory.reader", entity: "inventory.move", read: true },
    // Receiving, issuing and transferring all create movements.
    { group: "inventory.user", entity: "inventory.move", read: true, create: true },
    { group: "inventory.user", entity: "inventory.lot", read: true, create: true },
    {
      group: "inventory.manager",
      entity: "inventory.move",
      read: true,
      create: true,
      // adjust = stock count corrections, reverse = undo a movement, view_cost = see unit costs and values.
      actions: ["adjust", "reverse", "view_cost"],
    },
    { group: "inventory.manager", entity: "inventory.location", read: true, create: true, write: true },
    { group: "inventory.manager", entity: "inventory.value", read: true },
    { group: "inventory.manager", entity: "inventory.reorder", read: true, create: true, write: true, delete: true },
  ],
  menus: [{ key: "inventory.root", label: "Inventory", route: "/inventory", groups: ["inventory.reader"], sequence: 40 }],
  roles: [
    { name: "Inventory Reader", groups: ["inventory.reader"] },
    { name: "Storekeeper", groups: ["inventory.user"] },
    { name: "Inventory Manager", groups: ["inventory.manager"] },
  ],
  /** Virtual places that movements start or end at, kept at head office. */
  async install({ tx, tenantId }) {
    const root = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
    for (const [name, kind] of [["Suppliers", "supplier"], ["Customers", "customer"], ["Stock adjustments", "adjustment"], ["Production", "production"]] as const) {
      await tx.query("INSERT INTO location (tenant_id, outlet_id, name, kind) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [tenantId, root, name, kind]);
    }
    await tx.query("INSERT INTO location (tenant_id, outlet_id, name, kind) VALUES ($1,$2,'Main stock','internal') ON CONFLICT DO NOTHING", [tenantId, root]);
  },
  /** Companies installed before manufacturing existed get its virtual place now. */
  async upgrade({ tx, tenantId }) {
    const root = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
    if (!(await tx.query("SELECT 1 FROM location WHERE kind = 'production'")).rowCount) {
      await tx.query("INSERT INTO location (tenant_id, outlet_id, name, kind) VALUES ($1,$2,'Production','production') ON CONFLICT DO NOTHING", [tenantId, root]);
    }
  },
});
