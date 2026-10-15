import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "landed_cost",
  version: "0.1.0",
  label: "Imports: LC and landed costs",
  category: "Operations",
  application: true,
  depends: ["purchase_stock", "accounting"],
  entities: {
    "landed_cost.lc": { table: "lc", outletColumn: "outlet_id" },
    "landed_cost.cost": { table: "landed_cost", outletColumn: "outlet_id" },
  },
  appendOnlyTables: ["landed_cost_target", "landed_cost_line", "landed_cost", "lc"],
  groups: [
    { key: "landed_cost.reader", label: "Imports: Read only", implies: ["purchase.reader"], scopable: true },
    { key: "landed_cost.user", label: "Imports: Clerk (open LCs, draft landed costs)", implies: ["landed_cost.reader"], scopable: true },
    { key: "landed_cost.manager", label: "Imports: Manager (post landed costs, settle LCs)", implies: ["landed_cost.user"], scopable: true },
  ],
  acl: [
    { group: "landed_cost.reader", entity: "landed_cost.lc", read: true },
    { group: "landed_cost.reader", entity: "landed_cost.cost", read: true },
    { group: "landed_cost.user", entity: "landed_cost.lc", read: true, create: true, actions: ["open"] },
    { group: "landed_cost.user", entity: "landed_cost.cost", read: true, write: true, create: true, delete: true },
    // post = spread a landed cost onto the goods (changes stock value and the books); settle = apply the LC margin to the supplier.
    { group: "landed_cost.manager", entity: "landed_cost.lc", read: true, create: true, actions: ["open", "settle"] },
    { group: "landed_cost.manager", entity: "landed_cost.cost", read: true, write: true, create: true, delete: true, actions: ["post"] },
  ],
  menus: [{ key: "landed_cost.root", label: "Imports", route: "/imports", groups: ["landed_cost.reader"], sequence: 45 }],
  roles: [
    { name: "Imports Reader", groups: ["landed_cost.reader"] },
    { name: "Import Clerk", groups: ["landed_cost.user"] },
    { name: "Import Manager", groups: ["landed_cost.manager"] },
  ],
});
