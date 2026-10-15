import { defineModule } from "@/platform/modules/define";

/** Glue: record a supplier's bill against a purchase order. Installs itself when Purchasing and Invoicing are both present. */
export default defineModule({
  name: "purchase_billing",
  version: "0.1.0",
  label: "Purchasing + Invoicing",
  category: "Finance",
  depends: ["purchase", "billing"],
  autoInstallWith: ["purchase", "billing"],
  groups: [{ key: "purchase_billing.biller", label: "Bill entry (record supplier bills against orders)", implies: ["billing.user", "purchase.reader"], scopable: true }],
  roles: [{ name: "Bill Entry", groups: ["purchase_billing.biller"] }],
});
