import { withTenant } from "@/platform/db/tx";
import type { Ctx } from "@/platform/security/authorize";
import { UserError } from "@/platform/errors";
import { getSalesOrderTx } from "../sales/service";
import { postInvoiceTx, saveInvoiceTx } from "../billing/service";
import { createPayLink } from "../payments_online/service";

/**
 * Invoice a whole web order before anything is delivered (the customer pays first) and return the link to pay it. The posted invoice records the invoiced
 * quantities on the order, so invoicing the delivery later finds nothing left to bill.
 */
export async function invoiceUpfront(seller: Ctx, orderId: string): Promise<string> {
  const invoice = await withTenant(seller.tenantId, async (tx) => {
    const order = await getSalesOrderTx(tx, seller, orderId);
    if (order.status !== "confirmed") throw new UserError("The order isn't confirmed.");
    const draft = await saveInvoiceTx(tx, seller, {
      kind: "out_invoice", outletId: order.outlet_id, partyId: order.customer_id, invoiceDate: new Date().toISOString().slice(0, 10), termsDays: 0, ref: order.number, sourceType: "sales_order", sourceId: order.id,
      lines: order.lines.map((l) => ({ productId: l.product_id, description: l.description || l.product_name, qty: l.qty, unitPrice: l.unit_price, discountPct: l.discount_pct, taxRate: l.tax_rate, sourceLineId: l.id })),
    });
    return postInvoiceTx(tx, seller, draft.id);
  });
  await withTenant(seller.tenantId, (tx) => tx.query("UPDATE shop_order SET invoice_id = $2 WHERE order_id = $1", [orderId, invoice.id]));
  return (await createPayLink(seller, invoice.id)).token;
}
