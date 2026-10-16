import { defineJob } from "@/platform/jobs";
import { runDuePlans } from "./service";

// Daily: raise a request for every preventive plan whose date has come.
defineJob({
  type: "maintenance.plans",
  module: "maintenance",
  everySeconds: 6 * 60 * 60,
  handler: async ({ tenantId }) => {
    await runDuePlans(tenantId);
  },
});
