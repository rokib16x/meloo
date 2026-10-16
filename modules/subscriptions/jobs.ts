import { defineJob } from "@/platform/jobs";
import { runDueSubscriptions } from "./service";

// Every few hours: draft the invoices of subscriptions whose next period has begun.
defineJob({
  type: "subscriptions.bill",
  module: "subscriptions",
  everySeconds: 6 * 60 * 60,
  handler: async ({ tenantId }) => {
    await runDueSubscriptions(tenantId);
  },
});
