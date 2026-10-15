import { defineModule } from "@/platform/modules/define";

/** Glue: invoice a sales order for what has been delivered. Installs itself when Sales and Invoicing are both present. */
export default defineModule({
  name: "sales_billing",
  version: "0.1.0",
  label: "Sales + Invoicing",
  category: "Finance",
  depends: ["sales", "billing"],
  autoInstallWith: ["sales", "billing"],
  groups: [{ key: "sales_billing.invoicer", label: "Invoicer (bill sales orders)", implies: ["billing.user", "sales.reader"], scopable: true }],
  roles: [{ name: "Sales Invoicer", groups: ["sales_billing.invoicer"] }],
});
