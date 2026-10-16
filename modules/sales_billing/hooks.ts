import { onEvent } from "@/platform/events";
import { UserError, pgCode } from "@/platform/errors";
import { refreshSalesStatus } from "../sales/service";
import { registerCreditExposure } from "../sales/exposure";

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

// Unpaid invoices count against a customer's credit limit.
registerCreditExposure("sales_billing", async (tx, customerId) => {
  const r = await tx.query(
    "SELECT COALESCE(sum(d.residual), 0)::numeric(20,2)::text AS n FROM invoice_due_open d JOIN invoice i ON i.id = d.invoice_id WHERE i.party_id = $1 AND i.kind = 'out_invoice' AND i.status = 'posted'",
    [customerId],
  );
  return r.rows[0].n as string;
});
