import { onEvent } from "@/platform/events";
import { UserError, pgCode } from "@/platform/errors";
import { refreshSalesStatus } from "../sales/service";

interface Payload {
  invoiceId: string;
  kind: string;
  sourceType: string | null;
  sourceId: string | null;
  lines: { sourceLineId: string | null; qty: string }[];
}

// Posting an invoice records the invoiced quantity on the sales order lines (the database refuses more than was ordered).
onEvent<Payload>("invoice.posted", "sales_billing", async (tx, _ctx, p) => {
  if (p.kind !== "out_invoice" || p.sourceType !== "sales_order" || !p.sourceId) return;
  for (const l of p.lines) {
    if (l.sourceLineId) {
      await tx.query("UPDATE sales_line SET qty_invoiced = qty_invoiced + $2 WHERE id = $1", [l.sourceLineId, l.qty]).catch((e) => {
        if (pgCode(e) === "23514") throw new UserError("That is more than was ordered. Another invoice already covers some of these quantities.");
        throw e;
      });
    }
  }
  await refreshSalesStatus(tx, p.sourceId);
});

onEvent<Payload>("invoice.cancelled", "sales_billing", async (tx, _ctx, p) => {
  if (p.kind !== "out_invoice" || p.sourceType !== "sales_order" || !p.sourceId) return;
  for (const l of p.lines) {
    if (l.sourceLineId) await tx.query("UPDATE sales_line SET qty_invoiced = qty_invoiced - $2 WHERE id = $1", [l.sourceLineId, l.qty]);
  }
  await refreshSalesStatus(tx, p.sourceId);
});
