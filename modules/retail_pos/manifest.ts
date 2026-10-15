import { defineModule } from "@/platform/modules/define";

/** Glue: the till uses price lists and the extra barcodes. */
export default defineModule({
  name: "retail_pos",
  version: "0.1.0",
  label: "Retail + Point of sale",
  category: "Sales",
  depends: ["retail", "pos"],
  autoInstallWith: ["retail", "pos"],
});
