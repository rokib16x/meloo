import { defineModule } from "@/platform/modules/define";

/** Glue: deliver sold goods out of stock. Switches on by itself when Sales and Inventory are both installed. */
export default defineModule({
  name: "sales_stock",
  version: "0.1.0",
  label: "Sales + Inventory",
  category: "Sales",
  depends: ["sales", "inventory"],
  autoInstallWith: ["sales", "inventory"],
  entities: { "sales_stock.delivery": { table: "delivery", outletColumn: "outlet_id" } },
  appendOnlyTables: ["delivery_line", "delivery"],
  groups: [
    { key: "sales_stock.deliverer", label: "Deliverer (deliver sold goods from stock)", implies: ["inventory.user", "sales.reader"], scopable: true },
  ],
  acl: [
    { group: "sales_stock.deliverer", entity: "sales_stock.delivery", read: true, write: true, create: true, delete: true },
    { group: "sales.reader", entity: "sales_stock.delivery", read: true },
    { group: "sales.manager", entity: "sales_stock.delivery", read: true },
  ],
  roles: [{ name: "Deliverer", groups: ["sales_stock.deliverer"] }],
});
