import { defineModule } from "@/platform/modules/define";

/** Glue: an installment that has fallen due becomes a draft invoice tagged with the project. */
export default defineModule({
  name: "interior_billing",
  version: "0.1.0",
  label: "Interior projects + Invoicing",
  category: "Operations",
  depends: ["interior", "billing"],
  autoInstallWith: ["interior", "billing"],
});
