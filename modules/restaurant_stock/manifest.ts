import { defineModule } from "@/platform/modules/define";

/** Glue: a paid tab uses up the ingredients in each item's recipe (and in the chosen options) from the outlet's stock. */
export default defineModule({
  name: "restaurant_stock",
  version: "0.1.0",
  label: "Restaurant + Inventory",
  category: "Sales",
  depends: ["restaurant", "inventory"],
  autoInstallWith: ["restaurant", "inventory"],
  groups: [
    { key: "restaurant_stock.waiter", label: "Waiter that takes payment and uses stock", implies: ["restaurant.waiter", "inventory.user"], scopable: true },
    { key: "restaurant_stock.manager", label: "Restaurant manager that handles stock", implies: ["restaurant.manager", "inventory.user"], scopable: true },
  ],
  roles: [
    { name: "Waiter (stock)", groups: ["restaurant_stock.waiter"] },
    { name: "Restaurant Manager (stock)", groups: ["restaurant_stock.manager"] },
  ],
});
