import { defineJob } from "@/platform/jobs";
import { purgeTrash } from "./service";

// Daily: documents trashed longer ago than the company allows are deleted for good.
defineJob({ type: "documents.purge_trash", module: "documents", everySeconds: 24 * 60 * 60, handler: async ({ tenantId }) => { await purgeTrash(tenantId); } });
