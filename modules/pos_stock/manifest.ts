import { defineModule } from "@/platform/modules/define";

/**
 * Glue: every sale at the till takes goods out of the outlet's stock, and a refund can put them back.
 * Stock movements run as the cashier, so these groups add the storekeeper rights a till sale needs.
 */
export default defineModule({
  name: "pos_stock",
  version: "0.1.0",
  label: "Point of sale + Inventory",
  category: "Sales",
  depends: ["pos", "inventory"],
  autoInstallWith: ["pos", "inventory"],
  groups: [
    { key: "pos_stock.cashier", label: "Cashier that sells from stock", implies: ["pos.cashier", "inventory.user"], scopable: true },
    { key: "pos_stock.manager", label: "POS manager that handles stock", implies: ["pos.manager", "inventory.user"], scopable: true },
  ],
  roles: [
    { name: "Cashier (stock)", groups: ["pos_stock.cashier"] },
    { name: "POS Manager (stock)", groups: ["pos_stock.manager"] },
  ],
});
