import { withTenant } from "@/platform/db/tx";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

export interface UnbilledRow { order_id: string; number: string; party_name: string; order_date: string; to_bill: string; billed_early: string }

/**
 * Sales orders with goods delivered that are not invoiced yet (value before tax: what could be invoiced today), and, in `billed_early`,
 * anything invoiced ahead of delivery. Only orders the person may see.
 */
export async function salesToInvoice(ctx: Ctx): Promise<{ rows: UnbilledRow[]; total: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "sales.order", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "sales.order", "read");
    const { rows } = await tx.query(
      `SELECT o.id AS order_id, o.number, c.name AS party_name, o.order_date::text,
              COALESCE(sum(round(greatest(l.qty_delivered - l.qty_invoiced, 0) * l.unit_price * (1 - l.discount_pct / 100), 2)), 0)::numeric(20,2)::text AS to_bill,
              COALESCE(sum(round(greatest(l.qty_invoiced - l.qty_delivered, 0) * l.unit_price * (1 - l.discount_pct / 100), 2)), 0)::numeric(20,2)::text AS billed_early
         FROM (SELECT * FROM sales_order WHERE ${scope.sql}) o JOIN party c ON c.id = o.customer_id JOIN sales_line l ON l.order_id = o.id
        WHERE o.status IN ('confirmed', 'delivered') AND NOT l.is_optional
        GROUP BY o.id, o.number, c.name, o.order_date
       HAVING sum(greatest(l.qty_delivered - l.qty_invoiced, 0)) > 0 OR sum(greatest(l.qty_invoiced - l.qty_delivered, 0)) > 0
        ORDER BY o.order_date, o.number`,
      scope.params,
    );
    const total = (await tx.query("SELECT COALESCE(sum(x::numeric), 0)::numeric(20,2)::text AS t FROM unnest($1::text[]) x", [rows.map((r) => r.to_bill)])).rows[0].t as string;
    return { rows: rows as UnbilledRow[], total };
  });
}
