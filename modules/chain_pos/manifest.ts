import { defineModule } from "@/platform/modules/define";

/** Glue: the till charges the price pushed to its outlet and sells only what its outlet's central menu allows. */
export default defineModule({
  name: "chain_pos",
  version: "0.1.0",
  label: "Chain + Point of sale",
  category: "Operations",
  depends: ["chain", "pos"],
  autoInstallWith: ["chain", "pos"],
});
