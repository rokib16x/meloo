import { defineModule } from "@/platform/modules/define";

/** Running many outlets as one business: groups of outlets, franchise terms, central menus and price pushes, and franchise reporting. */
export default defineModule({
  name: "chain",
  version: "0.1.0",
  label: "Chain",
  category: "Operations",
  application: true,
  depends: ["catalog", "contacts"],
  entities: {
    "chain.group": { table: "chain_group", shared: true },
    "chain.outlet": { table: "chain_outlet", outletColumn: "outlet_id" },
    "chain.menu": { table: "chain_menu", shared: true },
    "chain.push": { table: "chain_price_push", shared: true },
  },
  ownedTables: ["chain_menu_outlet", "chain_menu_item", "chain_menu", "chain_group_member", "chain_group", "chain_outlet"],
  // Pushes and what they wrote are a price history: they stay.
  appendOnlyTables: ["chain_outlet_price", "chain_price_push_target", "chain_price_push_line", "chain_price_push"],
  groups: [
    // A franchisee sees the report for the outlets they are scoped to, and nothing else.
    { key: "chain.franchisee", label: "Chain: Franchisee (own outlets' sales and fees)", implies: ["base.user"], scopable: true },
    { key: "chain.reader", label: "Chain: Head office read only", implies: ["chain.franchisee", "catalog.user", "contacts.reader"] },
    { key: "chain.manager", label: "Chain: Head office manager (groups, terms, menus, price pushes)", implies: ["chain.reader"] },
  ],
  acl: [
    { group: "chain.franchisee", entity: "chain.outlet", read: true },
    { group: "chain.reader", entity: "chain.group", read: true },
    { group: "chain.reader", entity: "chain.menu", read: true },
    { group: "chain.reader", entity: "chain.push", read: true },
    // push = send a draft price change to its outlets; terms = set franchise terms.
    { group: "chain.manager", entity: "chain.group", read: true, write: true, create: true, delete: true },
    { group: "chain.manager", entity: "chain.menu", read: true, write: true, create: true, delete: true },
    { group: "chain.manager", entity: "chain.push", read: true, write: true, create: true, actions: ["push"] },
    { group: "chain.manager", entity: "chain.outlet", read: true, write: true, create: true, actions: ["terms"] },
  ],
  menus: [{ key: "chain.root", label: "Chain", route: "/chain", groups: ["chain.franchisee"], sequence: 15 }],
  roles: [
    { name: "Franchisee", groups: ["chain.franchisee"] },
    { name: "Chain Reader", groups: ["chain.reader"] },
    { name: "Chain Manager", groups: ["chain.manager"] },
  ],
});
