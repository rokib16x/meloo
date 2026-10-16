import { defineJob } from "@/platform/jobs";
import { sendDueReminders } from "./service";

// Every minute: mail the people of meetings that are about to start and asked for a reminder.
defineJob({
  type: "calendar.remind",
  module: "calendar",
  everySeconds: 60,
  handler: async ({ tenantId }) => {
    await sendDueReminders(tenantId);
  },
});
