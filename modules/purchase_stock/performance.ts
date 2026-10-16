import { withTenant } from "@/platform/db/tx";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

export interface VendorRow {
  supplier_id: string; supplier_name: string;
  /** Orders with at least one goods receipt done. */
  received_orders: number;
  /** Of those, how many had a promised date, and how many came in by it. */
  promised: number; on_time: number;
  /** Share of promised orders that arrived by the date, in percent. */
  on_time_pct: string | null;
  /** Average days after the promised date for the late ones. */
  avg_days_late: string | null;
  /** Quantity received against quantity ordered on those orders, in percent. */
  fill_pct: string | null;
}

/**
 * How suppliers keep their promises: of the orders they delivered, how many came in by the expected date, how late the late ones were, and how much of the
 * ordered quantity actually arrived. An order counts as on time when its first receipt was done on or before its expected date. `days` limits to recent orders.
 */
export async function vendorPerformance(ctx: Ctx, f: { days?: number } = {}): Promise<VendorRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "purchase.order", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "purchase.order", "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `AND o.order_date > current_date - $${params.push(f.days)}::int` : "";
    return (await tx.query(
      `WITH ord AS (
         SELECT o.id, o.supplier_id, o.expected_date,
                (SELECT min(r.done_at)::date FROM receipt r WHERE r.order_id = o.id AND r.status = 'done') AS first_in,
                (SELECT COALESCE(sum(pl.qty), 0) FROM purchase_line pl WHERE pl.order_id = o.id) AS ordered,
                (SELECT COALESCE(sum(rl.qty), 0) FROM receipt_line rl JOIN receipt r ON r.id = rl.receipt_id WHERE r.order_id = o.id AND r.status = 'done') AS received
           FROM (SELECT * FROM purchase_order WHERE ${scope.sql}) o WHERE o.status IN ('confirmed', 'received', 'done') ${recent}
       )
       SELECT s.id AS supplier_id, s.name AS supplier_name, count(*)::int AS received_orders,
              count(*) FILTER (WHERE ord.expected_date IS NOT NULL)::int AS promised,
              count(*) FILTER (WHERE ord.expected_date IS NOT NULL AND ord.first_in <= ord.expected_date)::int AS on_time,
              round(100.0 * count(*) FILTER (WHERE ord.expected_date IS NOT NULL AND ord.first_in <= ord.expected_date) / NULLIF(count(*) FILTER (WHERE ord.expected_date IS NOT NULL), 0), 0)::text AS on_time_pct,
              round(avg(ord.first_in - ord.expected_date) FILTER (WHERE ord.expected_date IS NOT NULL AND ord.first_in > ord.expected_date), 1)::text AS avg_days_late,
              round(100.0 * sum(ord.received) / NULLIF(sum(ord.ordered), 0), 0)::text AS fill_pct
         FROM ord JOIN party s ON s.id = ord.supplier_id WHERE ord.first_in IS NOT NULL
        GROUP BY s.id, s.name ORDER BY on_time_pct DESC NULLS LAST, count(*) DESC, s.name`,
      params,
    )).rows as VendorRow[];
  });
}
