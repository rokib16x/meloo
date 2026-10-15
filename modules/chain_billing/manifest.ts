import { defineModule } from "@/platform/modules/define";

/** Glue: draft each franchisee's royalty and marketing invoice from the month's sales. */
export default defineModule({
  name: "chain_billing",
  version: "0.1.0",
  label: "Chain + Invoicing",
  category: "Operations",
  depends: ["chain", "billing"],
  autoInstallWith: ["chain", "billing"],
  appendOnlyTables: ["chain_royalty_run"],
});
