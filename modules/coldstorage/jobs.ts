import { defineJob } from "@/platform/jobs";
import { snapshotAllContracts } from "./service";

// Every day, save today's stored weight for each active contract: the daily weight billing is built from these.
defineJob({
  type: "coldstorage.snapshot",
  module: "coldstorage",
  everySeconds: 24 * 60 * 60,
  handler: async ({ tenantId }) => {
    await snapshotAllContracts(tenantId, new Date().toISOString().slice(0, 10));
  },
});
