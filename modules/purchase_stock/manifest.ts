import { defineModule } from "@/platform/modules/define";

/** Glue: receive purchased goods into stock. Switches on by itself when Purchasing and Inventory are both installed. */
export default defineModule({
  name: "purchase_stock",
  version: "0.1.0",
  label: "Purchasing + Inventory",
  category: "Operations",
  depends: ["purchase", "inventory"],
  autoInstallWith: ["purchase", "inventory"],
  entities: { "purchase_stock.receipt": { table: "receipt", outletColumn: "outlet_id" } },
  appendOnlyTables: ["receipt_line", "receipt"],
  groups: [
    // A storekeeper who receives goods against orders: needs to see the order and move stock, not to buy.
    { key: "purchase_stock.receiver", label: "Goods receiver (receive against purchase orders)", implies: ["inventory.user", "purchase.reader"], scopable: true },
  ],
  acl: [
    { group: "purchase_stock.receiver", entity: "purchase_stock.receipt", read: true, write: true, create: true, delete: true },
    { group: "purchase.manager", entity: "purchase_stock.receipt", read: true },
    { group: "purchase.reader", entity: "purchase_stock.receipt", read: true },
  ],
  roles: [{ name: "Goods Receiver", groups: ["purchase_stock.receiver"] }],
});
