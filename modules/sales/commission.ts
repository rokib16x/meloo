import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ORDER = "sales.order";

export interface CommissionPlan { id: string; name: string; rate: string; basis: "ordered" | "delivered"; is_active: boolean; members: { id: string; name: string }[] }

export async function listCommissionPlans(ctx: Ctx): Promise<CommissionPlan[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const { rows } = await tx.query(
      `SELECT p.id, p.name, p.rate::text, p.basis, p.is_active,
              COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name) ORDER BY u.name) FROM sales_commission_member m JOIN app_user u ON u.id = m.user_id WHERE m.plan_id = p.id), '[]') AS members
         FROM sales_commission_plan p ORDER BY p.name`,
    );
    return rows as CommissionPlan[];
  });
}

const planInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Give the plan a name.").max(80),
  rate: z.string().trim().regex(/^\d{1,3}(\.\d{1,3})?$/, "Enter the percentage, like 2.5.").refine((v) => Number(v) > 0 && Number(v) <= 100, "The percentage must be above 0 and at most 100."),
  basis: z.enum(["ordered", "delivered"], { message: "Choose when commission is earned." }),
  isActive: z.boolean().optional(),
  memberIds: z.array(z.string().uuid()).max(200).optional(),
});

/** Add or change a plan and, when `memberIds` is given, who is on it. Managers only. A person is on at most one plan: choosing them here moves them. */
export async function saveCommissionPlan(ctx: Ctx, raw: z.input<typeof planInput>): Promise<string> {
  const d = check(planInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ORDER, "commissions", null);
    let id = d.id ?? "";
    try {
      if (id) {
        const r = await tx.query("UPDATE sales_commission_plan SET name = $2, rate = $3, basis = $4, is_active = COALESCE($5, is_active) WHERE id = $1 RETURNING id", [id, d.name, d.rate, d.basis, d.isActive ?? null]);
        if (r.rowCount !== 1) throw new UserError("That plan doesn't exist.");
      } else {
        id = (await tx.query("INSERT INTO sales_commission_plan (tenant_id, name, rate, basis, is_active) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.tenantId, d.name, d.rate, d.basis, d.isActive ?? true])).rows[0].id as string;
      }
    } catch (e) {
      if (uniqueViolation(e) !== null) throw new UserError("A plan with that name already exists.");
      throw e;
    }
    if (d.memberIds) {
      const ids = [...new Set(d.memberIds)];
      const ok = await tx.query("SELECT count(*)::int AS n FROM app_user WHERE id = ANY($1::uuid[]) AND is_active", [ids]);
      if (ok.rows[0].n !== ids.length) throw new UserError("One of the people chosen isn't available.");
      await tx.query("DELETE FROM sales_commission_member WHERE plan_id = $1", [id]);
      for (const u of ids) await tx.query("INSERT INTO sales_commission_member (tenant_id, plan_id, user_id) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, user_id) DO UPDATE SET plan_id = EXCLUDED.plan_id", [ctx.tenantId, id, u]);
    }
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'sales.commission.save',$3,$4,$5)", [ctx.tenantId, ctx.userId, ORDER, id, JSON.stringify({ name: d.name, rate: d.rate })]);
    return id;
  });
}

export async function deleteCommissionPlan(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ORDER, "commissions", null);
    await tx.query("DELETE FROM sales_commission_plan WHERE id = $1", [id]);
  });
}

export interface CommissionRow { user_id: string; user_name: string; plan_name: string; rate: string; basis: "ordered" | "delivered"; orders: number; net: string; commission: string }

/**
 * Per salesperson for a month: net sales (before tax) of the orders they created, on their plan's basis, and the commission at the plan's rate.
 * People with no plan are left out. A person who may only see their own orders sees only their own line.
 */
export async function commissionReport(ctx: Ctx, month: string): Promise<{ rows: CommissionRow[]; total: string }> {
  if (!/^\d{4}-\d{2}$/.test(month) || Number.isNaN(Date.parse(`${month}-01`))) throw new UserError("Choose a month.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const all = await canActAt(tx, ctx, catalogue, ORDER, "commissions", null);
    const params: unknown[] = [...scope.params, `${month}-01`];
    const from = `$${params.length}::date`;
    const only = all ? "" : `AND u.id = $${params.push(ctx.userId)}`;
    const { rows } = await tx.query(
      `SELECT u.id AS user_id, u.name AS user_name, p.name AS plan_name, p.rate::text, p.basis, count(o.id)::int AS orders,
              COALESCE(sum(o.subtotal), 0)::numeric(20,2)::text AS net, COALESCE(sum(round(o.subtotal * p.rate / 100, 2)), 0)::numeric(20,2)::text AS commission
         FROM sales_commission_member m JOIN sales_commission_plan p ON p.id = m.plan_id AND p.is_active JOIN app_user u ON u.id = m.user_id
         LEFT JOIN (SELECT * FROM sales_order WHERE ${scope.sql}) o ON o.created_by = u.id AND o.order_date >= ${from} AND o.order_date < ${from} + interval '1 month'
              AND ((p.basis = 'ordered' AND o.status IN ('confirmed','delivered','done')) OR (p.basis = 'delivered' AND o.status IN ('delivered','done')))
        WHERE TRUE ${only} GROUP BY u.id, u.name, p.name, p.rate, p.basis ORDER BY sum(o.subtotal) DESC NULLS LAST, u.name`,
      params,
    );
    const total = (await tx.query("SELECT COALESCE(sum(x::numeric), 0)::numeric(20,2)::text AS t FROM unnest($1::text[]) x", [rows.map((r) => r.commission)])).rows[0].t as string;
    return { rows: rows as CommissionRow[], total };
  });
}
