import { defineJob } from "@/platform/jobs";
import { sendRatingRequests, sendReminders } from "./service";

// Every few minutes: email reminders before appointments, and rating requests after the ones that ask for them.
defineJob({
  type: "appointments.followups",
  module: "appointments",
  everySeconds: 5 * 60,
  handler: async ({ tenantId }) => {
    await sendReminders(tenantId);
    await sendRatingRequests(tenantId);
  },
});
