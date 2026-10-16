import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check, isoDate } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ALLOC = "hr.allocation";

export interface AccrualPlan { id: string; name: string; type_id: string; type_name: string; days_per_month: string; after_months: number; starts_on: string; is_active: boolean; credited: number }

export async function listAccrualPlans(ctx: Ctx): Promise<AccrualPlan[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALLOC, "read");
    return (await tx.query(
      `SELECT p.id, p.name, p.type_id, t.name AS type_name, p.days_per_month::text, p.after_months, p.starts_on::text, p.is_active,
              (SELECT count(*)::int FROM hr_accrual_run r WHERE r.plan_id = p.id) AS credited
         FROM hr_accrual_plan p JOIN hr_leave_type t ON t.id = p.type_id ORDER BY p.name`,
    )).rows as AccrualPlan[];
  });
}

const input = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Name the plan.").max(80),
  typeId: z.string().uuid("Choose the kind of leave."),
  daysPerMonth: z.string().trim().regex(/^\d{1,2}(\.\d{1,2})?$/, "Enter the days per month, like 1.5.").refine((v) => Number(v) > 0 && Number(v) <= 31, "Days per month must be more than 0."),
  afterMonths: z.coerce.number().int().min(0).max(120).optional(),
  startsOn: isoDate,
  isActive: z.boolean().optional(),
});

/** Add or change an accrual plan. The first month that earns is the month of `startsOn`. HR officers only. */
export async function saveAccrualPlan(ctx: Ctx, raw: z.input<typeof input>): Promise<string> {
  const d = check(input, raw, UserError);
  const starts = `${d.startsOn.slice(0, 7)}-01`;
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALLOC, "create");
    try {
      if (d.id) {
        const r = await tx.query("UPDATE hr_accrual_plan SET name = $2, type_id = $3, days_per_month = $4, after_months = $5, starts_on = $6, is_active = COALESCE($7, is_active) WHERE id = $1 RETURNING id", [d.id, d.name, d.typeId, d.daysPerMonth, d.afterMonths ?? 0, starts, d.isActive ?? null]);
        if (r.rowCount !== 1) throw new UserError("That plan doesn't exist.");
        return d.id;
      }
      return (await tx.query("INSERT INTO hr_accrual_plan (tenant_id, name, type_id, days_per_month, after_months, starts_on, is_active, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [ctx.tenantId, d.name, d.typeId, d.daysPerMonth, d.afterMonths ?? 0, starts, d.isActive ?? true, ctx.userId])).rows[0].id as string;
    } catch (e) {
      if (uniqueViolation(e) !== null) throw new UserError("A plan with that name already exists.");
      throw e;
    }
  });
}

/** Delete a plan. Days already credited stay with the people; only future months stop. */
export async function deleteAccrualPlan(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALLOC, "delete");
    await tx.query("DELETE FROM hr_accrual_plan WHERE id = $1", [id]);
  });
}

/**
 * Credit the days for every active plan, for each month from the plan's start up to the month of `today` (so a month missed while the system was off is made up),
 * to every active employee with enough service for that month. Each plan, person and month is credited once. Returns how many credits were made.
 */
export async function runAccruals(tenantId: string, today = new Date().toISOString().slice(0, 10)): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const plans = (await tx.query("SELECT id, name, type_id, days_per_month::text, after_months, starts_on::text, created_by FROM hr_accrual_plan WHERE is_active ORDER BY starts_on FOR UPDATE", [])).rows as { id: string; name: string; type_id: string; days_per_month: string; after_months: number; starts_on: string; created_by: string }[];
    let made = 0;
    for (const p of plans) {
      const months = (await tx.query("SELECT to_char(m, 'YYYY-MM-DD') AS m FROM generate_series($1::date, date_trunc('month', $2::date)::date, interval '1 month') m", [p.starts_on, today])).rows as { m: string }[];
      for (const { m } of months.slice(-36)) {
        const due = await tx.query(
          `SELECT e.id, e.user_id FROM hr_employee e
            WHERE e.state = 'active' AND e.hire_date IS NOT NULL AND e.hire_date <= ($1::date + interval '1 month' - interval '1 day')::date
              AND (e.hire_date + make_interval(months => $2::int)) <= ($1::date + interval '1 month' - interval '1 day')::date
              AND NOT EXISTS (SELECT 1 FROM hr_accrual_run r WHERE r.plan_id = $3 AND r.employee_id = e.id AND r.month = $1::date)`,
          [m, p.after_months, p.id],
        );
        for (const e of due.rows as { id: string; user_id: string | null }[]) {
          const a = await tx.query(
            "INSERT INTO hr_allocation (tenant_id, employee_id, user_id, type_id, days, valid_from, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
            [tenantId, e.id, e.user_id, p.type_id, p.days_per_month, m, `Accrual: ${p.name} (${m.slice(0, 7)})`, p.created_by],
          );
          await tx.query("INSERT INTO hr_accrual_run (tenant_id, plan_id, employee_id, month, allocation_id) VALUES ($1,$2,$3,$4,$5)", [tenantId, p.id, e.id, m, a.rows[0].id]);
          made++;
        }
      }
    }
    return made;
  });
}

/** Run the credits now, for the signed-in HR officer's company. */
export async function runAccrualsNow(ctx: Ctx): Promise<number> {
  await withTenant(ctx.tenantId, (tx) => assertCan(tx, ctx, catalogue, ALLOC, "create"));
  return runAccruals(ctx.tenantId);
}
