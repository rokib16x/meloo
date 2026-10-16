import { defineJob } from "@/platform/jobs";
import { runAccruals } from "./accrual";

// Every few hours: credit the leave that accrual plans earn each month. Safe to repeat; each month is credited once.
defineJob({
  type: "hr.accruals",
  module: "hr",
  everySeconds: 6 * 60 * 60,
  handler: async ({ tenantId }) => {
    await runAccruals(tenantId);
  },
});
