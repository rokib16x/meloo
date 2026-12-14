import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, insertRow, updateRow } from "@/platform/data/crud";
import { check } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { scheduleActivityTx } from "@/platform/records/chatter";
import { assertCan, assertRowAccess, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const PLAN = "hr.plan";
const STEP = "hr.plan_step";
const EMP = "hr.employee";

import type { PlanKind, Responsible } from "./plans-defaults";
export type { PlanKind, Responsible } from "./plans-defaults";
export { DEFAULT_PLANS } from "./plans-defaults";
export interface PlanStep { id: string; plan_id: string; sequence: number; summary: string; kind: string; responsible: Responsible; user_id: string | null; user_name: string | null; due_days: number }
export interface Plan { id: string; name: string; kind: PlanKind; is_active: boolean; steps: PlanStep[] }

const friendly = (e: unknown): never => {
  if (uniqueViolation(e)) throw new UserError("A plan with this name already exists.");
  throw e;
};

/** Every plan with its steps in order. `activeOnly` gives the ones that can be launched. */
export async function listPlans(ctx: Ctx, activeOnly = false): Promise<Plan[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PLAN, "read");
    const plans = (await tx.query(`SELECT id, name, kind, is_active FROM hr_plan ${activeOnly ? "WHERE is_active" : ""} ORDER BY kind, name`)).rows as Omit<Plan, "steps">[];
    const steps = (await tx.query(
      `SELECT s.id, s.plan_id, s.sequence, s.summary, s.kind, s.responsible, s.user_id, u.name AS user_name, s.due_days
         FROM hr_plan_step s LEFT JOIN app_user u ON u.id = s.user_id ORDER BY s.sequence, s.summary`)).rows as PlanStep[];
    return plans.map((p) => ({ ...p, steps: steps.filter((s) => s.plan_id === p.id) }));
  });
}

const planInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Give the plan a name.").max(80),
  kind: z.enum(["onboarding", "offboarding", "other"]).default("onboarding"),
  isActive: z.boolean().default(true),
});

export async function savePlan(ctx: Ctx, raw: z.input<typeof planInput>): Promise<string> {
  const d = check(planInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cols = { name: d.name, kind: d.kind, is_active: d.isActive };
    if (d.id) return (await updateRow<{ id: string }>(tx, ctx, catalogue, PLAN, d.id, cols)).id;
    return (await insertRow<{ id: string }>(tx, ctx, catalogue, PLAN, cols)).id;
  }).catch(friendly);
}

export async function deletePlan(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, PLAN, id));
}

const stepInput = z.object({
  id: z.string().uuid().optional(),
  planId: z.string().uuid(),
  summary: z.string().trim().min(1, "Say what needs doing.").max(300),
  kind: z.enum(["todo", "call", "email", "meeting", "upload"]).default("todo"),
  responsible: z.enum(["employee", "manager", "launcher", "user"]).default("launcher"),
  userId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  dueDays: z.coerce.number().int().min(-365, "Use a number of days within a year.").max(365, "Use a number of days within a year.").default(0),
  sequence: z.coerce.number().int().min(0).max(10000).optional(),
}).refine((d) => d.responsible !== "user" || !!d.userId, { message: "Choose who does this step.", path: ["userId"] });

export async function savePlanStep(ctx: Ctx, raw: z.input<typeof stepInput>): Promise<void> {
  const d = check(stepInput, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, PLAN, "write", d.planId);
    const cols: Record<string, unknown> = { plan_id: d.planId, summary: d.summary, kind: d.kind, responsible: d.responsible, user_id: d.responsible === "user" ? d.userId : null, due_days: d.dueDays };
    if (d.id) {
      if (d.sequence !== undefined) cols.sequence = d.sequence;
      await updateRow(tx, ctx, catalogue, STEP, d.id, cols);
    } else {
      const next = (await tx.query("SELECT coalesce(max(sequence), 0) + 10 AS n FROM hr_plan_step WHERE plan_id = $1", [d.planId])).rows[0].n as number;
      await insertRow(tx, ctx, catalogue, STEP, { ...cols, sequence: d.sequence ?? next });
    }
  });
}

export async function deletePlanStep(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, STEP, id));
}

const addDays = (n: number) => { const x = new Date(); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/**
 * Launch a plan on one employee: each step becomes a planned activity on the employee's record, all in one transaction.
 * A step for the employee or their manager goes to the launcher instead when that person has no login, and says so.
 */
export async function launchPlan(ctx: Ctx, planId: string, employeeId: string): Promise<{ activities: number; reassigned: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PLAN, "read");
    await assertRowAccess(tx, ctx, catalogue, EMP, "write", employeeId);
    const plan = (await tx.query("SELECT name, is_active FROM hr_plan WHERE id = $1", [planId])).rows[0] as { name: string; is_active: boolean } | undefined;
    if (!plan) throw new UserError("That plan can't be found.");
    if (!plan.is_active) throw new UserError("This plan is switched off.");
    const steps = (await tx.query("SELECT summary, kind, responsible, user_id, due_days FROM hr_plan_step WHERE plan_id = $1 ORDER BY sequence, summary", [planId])).rows as Pick<PlanStep, "summary" | "kind" | "responsible" | "user_id" | "due_days">[];
    if (steps.length === 0) throw new UserError("This plan has no steps yet.");
    const emp = (await tx.query(
      "SELECT e.user_id, m.user_id AS manager_user_id FROM hr_employee e LEFT JOIN hr_employee m ON m.id = e.manager_id WHERE e.id = $1", [employeeId])).rows[0] as { user_id: string | null; manager_user_id: string | null };
    let reassigned = 0;
    for (const st of steps) {
      const wanted = st.responsible === "employee" ? emp.user_id : st.responsible === "manager" ? emp.manager_user_id : st.responsible === "user" ? st.user_id : ctx.userId;
      if (!wanted) reassigned++;
      await scheduleActivityTx(tx, ctx, catalogue, {
        entity: EMP, recordId: employeeId, kind: st.kind, dueOn: addDays(st.due_days), assigneeId: wanted ?? ctx.userId,
        summary: wanted ? st.summary : `${st.summary} (${st.responsible === "employee" ? "for the employee, who has no login" : "for the manager, who has no login"})`,
      });
    }
    return { activities: steps.length, reassigned };
  });
}

/** Logins a step can be given to by name. */
export async function planAssignees(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PLAN, "read");
    return (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows;
  });
}
