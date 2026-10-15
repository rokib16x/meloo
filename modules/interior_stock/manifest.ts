import { defineModule } from "@/platform/modules/define";

/** Glue: take materials out of stock for a project. The cost lands in the books with the project's tag. */
export default defineModule({
  name: "interior_stock",
  version: "0.1.0",
  label: "Interior projects + Inventory",
  category: "Operations",
  depends: ["interior", "inventory"],
  autoInstallWith: ["interior", "inventory"],
  groups: [{ key: "interior_stock.site", label: "Site engineer that takes stock for projects", implies: ["interior.site", "inventory.user"], scopable: true }],
  roles: [{ name: "Site Engineer (stock)", groups: ["interior_stock.site"] }],
});
