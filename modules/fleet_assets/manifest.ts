import { defineModule } from "@/platform/modules/define";

/** Glue: a van with a purchase cost becomes a fixed asset tagged to that van, so its depreciation counts in profit per van. */
export default defineModule({
  name: "fleet_assets",
  version: "0.1.0",
  label: "Fleet + Assets",
  category: "Finance",
  depends: ["fleet", "assets"],
  autoInstallWith: ["fleet", "assets"],
});
