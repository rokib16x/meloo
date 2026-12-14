import { defineModule } from "@/platform/modules/define";

/** Dine-in and takeaway service: the floor, open tabs, kitchen and bar tickets, modifiers, and recipes that use up ingredients. */
export default defineModule({
  name: "restaurant",
  version: "0.3.0",
  label: "Restaurant",
  category: "Sales",
  application: true,
  depends: ["pos"],
  entities: {
    "restaurant.table": { table: "rest_table", outletColumn: "outlet_id" },
    "restaurant.floor": { table: "rest_floor", outletColumn: "outlet_id" },
    "restaurant.tab": { table: "rest_tab", outletColumn: "outlet_id" },
    "restaurant.ticket": { table: "rest_ticket", outletColumn: "outlet_id" },
    "restaurant.menu": { table: "rest_modifier_group", shared: true },
    "restaurant.recipe": { table: "rest_recipe", shared: true },
  },
  ownedTables: [
    "rest_setting", "rest_ticket_line", "rest_stock_shortage", "rest_tab_line", "rest_product_group", "rest_modifier_ingredient", "rest_modifier", "rest_modifier_group",
    "rest_recipe_line", "rest_recipe", "rest_item", "rest_table", "rest_floor",
  ],
  // Tabs and tickets are the service record: they stay once they exist.
  appendOnlyTables: ["rest_tab", "rest_ticket"],
  groups: [
    { key: "restaurant.waiter", label: "Restaurant: Waiter (tables, tabs, send to kitchen)", implies: ["pos.cashier"], scopable: true },
    { key: "restaurant.kitchen", label: "Restaurant: Kitchen and bar (see and advance tickets)", implies: ["base.user"], scopable: true },
    { key: "restaurant.manager", label: "Restaurant: Manager (tables, menu choices, recipes, void sent items)", implies: ["restaurant.waiter", "restaurant.kitchen"], scopable: true },
  ],
  acl: [
    { group: "restaurant.waiter", entity: "restaurant.table", read: true },
    { group: "restaurant.waiter", entity: "restaurant.floor", read: true },
    { group: "restaurant.waiter", entity: "restaurant.tab", read: true, write: true, create: true },
    { group: "restaurant.waiter", entity: "restaurant.ticket", read: true, create: true },
    { group: "restaurant.waiter", entity: "restaurant.menu", read: true },
    { group: "restaurant.kitchen", entity: "restaurant.ticket", read: true, write: true },
    { group: "restaurant.kitchen", entity: "restaurant.tab", read: true },
    { group: "restaurant.manager", entity: "restaurant.table", read: true, write: true, create: true, delete: true },
    { group: "restaurant.manager", entity: "restaurant.floor", read: true, write: true, create: true, delete: true },
    { group: "restaurant.manager", entity: "restaurant.tab", read: true, write: true, create: true, actions: ["void_sent"] },
    { group: "restaurant.manager", entity: "restaurant.menu", read: true, write: true, create: true, delete: true },
    { group: "restaurant.manager", entity: "restaurant.recipe", read: true, write: true, create: true, delete: true },
  ],
  menus: [{ key: "restaurant.root", label: "Restaurant", route: "/restaurant", groups: ["restaurant.waiter", "restaurant.kitchen"], sequence: 18 }],
  roles: [
    { name: "Waiter", groups: ["restaurant.waiter"] },
    { name: "Kitchen", groups: ["restaurant.kitchen"] },
    { name: "Restaurant Manager", groups: ["restaurant.manager"] },
  ],
});
