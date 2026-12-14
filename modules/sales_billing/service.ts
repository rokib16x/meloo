import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import type { Ctx } from "@/platform/security/authorize";
import { getSalesOrderTx } from "../sales/service";
import { saveInvoiceTx, type Invoice } from "../billing/service";

/**
 * Draft an invoice for what has been delivered and not yet invoiced on a confirmed sales order
 * (services count as delivered when the order is confirmed). Posting the invoice records the invoiced quantities
 * on the order; see hooks.ts.
 */
export async function invoiceSalesOrder(ctx: Ctx, orderId: string, opts: { termsDays?: number } = {}): Promise<Invoice> {
  return withTenant(ctx.tenantId, async (tx) => {
    const order = await getSalesOrderTx(tx, ctx, orderId);
    if (order.status === "draft" || order.status === "cancelled") throw new UserError("Only confirmed orders can be invoiced.");
    const lines = order.lines
      .map((l) => ({ l, left: Number(l.qty_delivered) - Number(l.qty_invoiced) }))
      .filter((x) => x.left > 0);
    if (!lines.length) throw new UserError("Nothing to invoice yet. Deliver the goods first, or everything is already invoiced.");
    // Quantities are exact in the database; recompute the remainder there rather than trusting JS arithmetic.
    const rows = (await tx.query("SELECT id, (qty_delivered - qty_invoiced)::text AS left FROM sales_line WHERE order_id = $1 AND qty_delivered > qty_invoiced", [orderId])).rows;
    const left = new Map(rows.map((r) => [r.id as string, r.left as string]));
    return saveInvoiceTx(tx, ctx, {
      kind: "out_invoice",
      outletId: order.outlet_id,
      partyId: order.customer_id,
      invoiceDate: new Date().toISOString().slice(0, 10),
      termsDays: opts.termsDays ?? 0,
      ref: order.number,
      sourceType: "sales_order",
      sourceId: order.id,
      salespersonId: order.created_by,
      tags: order.tags,
      lines: lines.map(({ l }) => ({
        productId: l.product_id,
        description: l.description || l.product_name,
        qty: left.get(l.id)!,
        unitPrice: l.unit_price,
        discountPct: l.discount_pct,
        taxRate: l.tax_rate,
        sourceLineId: l.id,
      })),
    });
  });
}
