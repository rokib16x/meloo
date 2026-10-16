import { defineModule } from "@/platform/modules/define";

/** Glue: an approved expense is booked as an expense owed to the employee; paying it back books the payment. Installs itself when Expenses and Accounting are both present. */
export default defineModule({
  name: "expenses_accounting",
  version: "0.1.0",
  label: "Expenses + Accounting",
  category: "Finance",
  depends: ["expenses", "accounting"],
  autoInstallWith: ["expenses", "accounting"],
});
