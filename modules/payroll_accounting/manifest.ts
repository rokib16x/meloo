import { defineModule } from "@/platform/modules/define";

/** Glue: a confirmed pay run is booked as salary cost owed to staff (less deductions held back); paying it books the money going out. */
export default defineModule({
  name: "payroll_accounting",
  version: "0.1.0",
  label: "Payroll + Accounting",
  category: "Finance",
  depends: ["payroll", "accounting"],
  autoInstallWith: ["payroll", "accounting"],
});
