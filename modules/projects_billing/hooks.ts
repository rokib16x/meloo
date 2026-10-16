import { onEvent } from "@/platform/events";

interface Payload { invoiceId: string; sourceType: string | null }

// A cancelled invoice frees its hours so they can be billed again.
onEvent<Payload>("invoice.cancelled", "projects_billing", async (tx, _ctx, p) => {
  if (p.sourceType !== "project_time") return;
  await tx.query("UPDATE timesheet_line SET invoice_id = NULL WHERE invoice_id = $1", [p.invoiceId]);
});
