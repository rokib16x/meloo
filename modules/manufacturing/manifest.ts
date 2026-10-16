import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "manufacturing",
  version: "0.3.0",
  label: "Manufacturing",
  category: "Operations",
  application: true,
  depends: ["inventory"],
  entities: {
    "manufacturing.bom": { table: "mrp_bom", shared: true },
    "manufacturing.order": { table: "mrp_order", shared: true },
    "manufacturing.work_center": { table: "mrp_work_center", shared: true },
    "manufacturing.work_order": { table: "mrp_work_order", shared: true },
  },
  ownedTables: ["mrp_bom_byproduct", "mrp_work_order", "mrp_operation", "mrp_work_center", "mrp_order_line", "mrp_order", "mrp_bom_line", "mrp_bom"],
  groups: [
    { key: "manufacturing.reader", label: "Manufacturing: Read only", implies: ["inventory.reader"], scopable: true },
    { key: "manufacturing.user", label: "Manufacturing: Operator (confirm and make orders)", implies: ["manufacturing.reader", "inventory.user"] },
    { key: "manufacturing.manager", label: "Manufacturing: Manager (bills of materials, cancel, delete)", implies: ["manufacturing.user"] },
  ],
  acl: [
    { group: "manufacturing.reader", entity: "manufacturing.bom", read: true },
    { group: "manufacturing.reader", entity: "manufacturing.order", read: true },
    { group: "manufacturing.reader", entity: "manufacturing.work_center", read: true },
    { group: "manufacturing.reader", entity: "manufacturing.work_order", read: true },
    { group: "manufacturing.user", entity: "manufacturing.order", read: true, write: true, create: true, actions: ["produce"] },
    { group: "manufacturing.user", entity: "manufacturing.work_order", read: true, write: true },
    { group: "manufacturing.manager", entity: "manufacturing.work_center", read: true, write: true, create: true, delete: true },
    { group: "manufacturing.manager", entity: "manufacturing.work_order", read: true, write: true, delete: true },
    { group: "manufacturing.manager", entity: "manufacturing.bom", read: true, write: true, create: true, delete: true, actions: ["export"] },
    { group: "manufacturing.manager", entity: "manufacturing.order", read: true, write: true, create: true, delete: true, actions: ["produce", "export"] },
  ],
  menus: [{ key: "manufacturing.root", label: "Manufacturing", route: "/manufacturing", groups: ["manufacturing.reader"], sequence: 42 }],
  roles: [
    { name: "Manufacturing Reader", groups: ["manufacturing.reader"] },
    { name: "Production Operator", groups: ["manufacturing.user"] },
    { name: "Manufacturing Manager", groups: ["manufacturing.manager"] },
  ],
});
