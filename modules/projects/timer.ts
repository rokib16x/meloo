import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { logTime } from "./service";

export interface Timer { project_id: string; project_name: string; task_id: string | null; task_title: string | null; description: string | null; started_at: string }

const TIME = "projects.timesheet";
const SELECT = `SELECT t.project_id, p.name AS project_name, t.task_id, k.title AS task_title, t.description, t.started_at::text
                  FROM timesheet_timer t JOIN project p ON p.id = t.project_id LEFT JOIN project_task k ON k.id = t.task_id`;

/** The timer this person has running, if any. */
export async function currentTimer(ctx: Ctx): Promise<Timer | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TIME, "create");
    return ((await tx.query(`${SELECT} WHERE t.user_id = $1`, [ctx.userId])).rows[0] as Timer | undefined) ?? null;
  });
}

/** Start counting on a project (and task). A timer already running is stopped first and its time is logged, so there is never more than one. */
export async function startTimer(ctx: Ctx, input: { projectId: string; taskId?: string; description?: string }): Promise<Timer> {
  const running = await currentTimer(ctx);
  if (running) await stopTimer(ctx);
  await withTenant(ctx.tenantId, async (tx) => {
    const p = (await tx.query("SELECT state FROM project WHERE id = $1", [input.projectId])).rows[0];
    if (!p) throw new UserError("Choose a project.");
    if (p.state !== "active") throw new UserError("This project is closed. Reopen it to log hours.");
    if (input.taskId) {
      const k = (await tx.query("SELECT project_id, state FROM project_task WHERE id = $1", [input.taskId])).rows[0];
      if (!k || k.project_id !== input.projectId) throw new UserError("That task doesn't belong to this project.");
      if (k.state === "cancelled") throw new UserError("That task was cancelled.");
    }
    await tx.query("INSERT INTO timesheet_timer (tenant_id, user_id, project_id, task_id, description) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, ctx.userId, input.projectId, input.taskId || null, input.description?.trim().slice(0, 500) || null]);
  });
  return (await currentTimer(ctx))!;
}

/** Stop the timer and log what it counted, rounded to the nearest minute (at least one minute, at most a day). Returns the hours logged. */
export async function stopTimer(ctx: Ctx): Promise<string> {
  const t = await currentTimer(ctx);
  if (!t) throw new UserError("No timer is running.");
  const { hours, date } = await withTenant(ctx.tenantId, async (tx: Tx) => {
    const r = (await tx.query("SELECT least(greatest(round(extract(epoch FROM (now() - started_at)) / 3600, 2), 0.02), 24)::text AS h, started_at::date::text AS d FROM timesheet_timer WHERE user_id = $1", [ctx.userId])).rows[0];
    return { hours: r.h as string, date: r.d as string };
  });
  await logTime(ctx, { projectId: t.project_id, taskId: t.task_id ?? undefined, workDate: date, hours, description: t.description ?? undefined });
  await discardTimer(ctx);
  return hours;
}

/** Throw the running timer away without logging anything. */
export async function discardTimer(ctx: Ctx): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await tx.query("DELETE FROM timesheet_timer WHERE user_id = $1", [ctx.userId]);
  });
}
