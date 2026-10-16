import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ORDER = "sales.order";
const firstOfMonth = (m: string): string => {
  if (!/^\d{4}-\d{2}(-\d{2})?$/.test(m)) throw new UserError("Choose a month.");
  const d = `${m.slice(0, 7)}-01`;
  if (Number.isNaN(Date.parse(d))) throw new UserError("Choose a month.");
  return d;
};

/** Set (or clear, with an empty amount) one person's target for a month. Managers only. */
export async function setSalesTarget(ctx: Ctx, input: { userId: string; month: string; amount: string | null }): Promise<void> {
  const month = firstOfMonth(input.month);
  const raw = input.amount === null || input.amount.trim() === "" ? null : input.amount.trim();
  if (raw !== null && !/^\d{1,18}(\.\d{1,2})?$/.test(raw)) throw new UserError("Enter a target like 100000.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ORDER, "targets", null);
    const u = await tx.query("SELECT 1 FROM app_user WHERE id = $1 AND is_active", [input.userId]);
    if (u.rowCount !== 1) throw new UserError("Choose a person.");
    if (raw === null) await tx.query("DELETE FROM sales_target WHERE user_id = $1 AND month = $2", [input.userId, month]);
    else await tx.query("INSERT INTO sales_target (tenant_id, user_id, month, amount) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, user_id, month) DO UPDATE SET amount = EXCLUDED.amount", [ctx.tenantId, input.userId, month, raw]);
  });
}

export interface TargetRow { user_id: string; user_name: string; target: string | null; achieved: string; orders: number; percent: string | null; remaining: string | null }

/**
 * Per person for a month: the target, what they confirmed that month (orders they created, confirmed, delivered or done) and how far along they are.
 * People who may only see their own orders see only themselves; managers see everyone who has a target or sold something.
 */
export async function targetProgress(ctx: Ctx, month: string): Promise<TargetRow[]> {
  const from = firstOfMonth(month);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const all = await canActAt(tx, ctx, catalogue, ORDER, "targets", null);
    const params: unknown[] = [...scope.params, from];
    const m = `$${params.length}::date`;
    const only = all ? "" : `AND u.id = $${params.push(ctx.userId)}`;
    const r = await tx.query(
      `WITH sold AS (
         SELECT o.created_by AS user_id, sum(o.total) AS achieved, count(*)::int AS orders FROM (SELECT * FROM sales_order WHERE ${scope.sql}) o
          WHERE o.status IN ('confirmed', 'delivered', 'done') AND o.confirmed_at >= ${m} AND o.confirmed_at < (${m} + interval '1 month') GROUP BY 1
       )
       SELECT u.id AS user_id, u.name AS user_name, t.amount::text AS target, COALESCE(s.achieved, 0)::numeric(20,2)::text AS achieved, COALESCE(s.orders, 0) AS orders,
              CASE WHEN t.amount > 0 THEN round(COALESCE(s.achieved, 0) * 100 / t.amount, 1)::text END AS percent,
              CASE WHEN t.amount IS NOT NULL THEN GREATEST(t.amount - COALESCE(s.achieved, 0), 0)::numeric(20,2)::text END AS remaining
         FROM app_user u LEFT JOIN sales_target t ON t.user_id = u.id AND t.month = ${m} LEFT JOIN sold s ON s.user_id = u.id
        WHERE (t.id IS NOT NULL OR s.user_id IS NOT NULL) ${only} ORDER BY COALESCE(s.achieved, 0) DESC, u.name`,
      params,
    );
    return r.rows as TargetRow[];
  });
}
