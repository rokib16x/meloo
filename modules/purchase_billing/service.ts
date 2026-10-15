import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import type { Ctx } from "@/platform/security/authorize";
import { settingsTx } from "../accounting/service";
import { getPurchaseOrderTx } from "../purchase/service";
import { saveInvoiceTx, type Invoice } from "../billing/service";

/**
 * Draft a supplier bill for what has been received and not yet billed on a purchase order
 * (services count in full). With stock valuation switched on, goods are debited to "goods received not billed",
 * which clears the entry made when the goods came in; otherwise they go to the default purchase expense account.
 */
export async function billPurchaseOrder(ctx: Ctx, orderId: string, opts: { supplierRef?: string; termsDays?: number } = {}): Promise<Invoice> {
  return withTenant(ctx.tenantId, async (tx) => {
    const order = await getPurchaseOrderTx(tx, ctx, orderId);
    if (order.status === "draft" || order.status === "cancelled") throw new UserError("Only confirmed orders can be billed.");
    const rows = (
      await tx.query(
        `SELECT l.id, (CASE WHEN p.kind = 'goods' THEN l.qty_received ELSE l.qty END - l.qty_billed)::text AS left
           FROM purchase_line l JOIN product p ON p.id = l.product_id WHERE l.order_id = $1
            AND (CASE WHEN p.kind = 'goods' THEN l.qty_received ELSE l.qty END) > l.qty_billed`,
        [orderId],
      )
    ).rows;
    if (!rows.length) throw new UserError("Nothing to bill yet. Receive the goods first, or everything is already billed.");
    const left = new Map(rows.map((r) => [r.id as string, r.left as string]));
    const stockOn = (await tx.query("SELECT 1 FROM module_state WHERE module = 'stock_account' AND state = 'installed'")).rowCount === 1;
    const grni = stockOn ? (await settingsTx(tx)).goods_received_not_billed : undefined;

    return saveInvoiceTx(tx, ctx, {
      kind: "in_bill",
      outletId: order.outlet_id,
      partyId: order.supplier_id,
      invoiceDate: new Date().toISOString().slice(0, 10),
      termsDays: opts.termsDays ?? 0,
      ref: opts.supplierRef ?? order.number,
      sourceType: "purchase_order",
      sourceId: order.id,
      tags: order.tags,
      lines: order.lines
        .filter((l) => left.has(l.id))
        .map((l) => ({
          productId: l.product_id,
          description: l.description || l.product_name,
          qty: left.get(l.id)!,
          unitPrice: l.unit_cost,
          taxRate: l.tax_rate,
          sourceLineId: l.id,
          accountId: l.kind === "goods" ? grni : undefined,
        })),
    });
  });
}
