import { withTenant } from "@/platform/db/tx";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

export interface UnbilledPurchaseRow { order_id: string; number: string; party_name: string; order_date: string; to_bill: string; billed_early: string }

/**
 * Purchase orders with goods received that are not billed yet (value before tax: the bills still to come), and, in `billed_early`,
 * anything billed before the goods arrived.
 */
export async function purchaseToBill(ctx: Ctx): Promise<{ rows: UnbilledPurchaseRow[]; total: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "purchase.order", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "purchase.order", "read");
    const { rows } = await tx.query(
      `SELECT o.id AS order_id, o.number, s.name AS party_name, o.order_date::text,
              COALESCE(sum(round(greatest(l.qty_received - l.qty_billed, 0) * l.unit_cost, 2)), 0)::numeric(20,2)::text AS to_bill,
              COALESCE(sum(round(greatest(l.qty_billed - l.qty_received, 0) * l.unit_cost, 2)), 0)::numeric(20,2)::text AS billed_early
         FROM (SELECT * FROM purchase_order WHERE ${scope.sql}) o JOIN party s ON s.id = o.supplier_id JOIN purchase_line l ON l.order_id = o.id
        WHERE o.status IN ('confirmed', 'received')
        GROUP BY o.id, o.number, s.name, o.order_date
       HAVING sum(greatest(l.qty_received - l.qty_billed, 0)) > 0 OR sum(greatest(l.qty_billed - l.qty_received, 0)) > 0
        ORDER BY o.order_date, o.number`,
      scope.params,
    );
    const total = (await tx.query("SELECT COALESCE(sum(x::numeric), 0)::numeric(20,2)::text AS t FROM unnest($1::text[]) x", [rows.map((r) => r.to_bill)])).rows[0].t as string;
    return { rows: rows as UnbilledPurchaseRow[], total };
  });
}
