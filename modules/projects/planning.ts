import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check, isoDate } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertRowAccess, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const TASK = "projects.task";
const MILESTONE = "projects.milestone";
const PROJECT = "projects.project";

// ---------------------------------------------------------------- dependencies

export interface TaskLink { id: string; number: string; title: string; state: "open" | "done" | "cancelled" }

/** The numbers of the open tasks this task is waiting for. Used before a task is finished. */
export async function openBlockersTx(tx: Tx, taskId: string): Promise<string[]> {
  const r = await tx.query("SELECT b.number FROM project_task_dep d JOIN project_task b ON b.id = d.blocked_by_id WHERE d.task_id = $1 AND b.state = 'open' ORDER BY b.number", [taskId]);
  return r.rows.map((x) => x.number as string);
}

export async function listDependencies(ctx: Ctx, taskId: string): Promise<{ waitingFor: TaskLink[]; blocking: TaskLink[] }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, TASK, taskId);
    const w = await tx.query("SELECT b.id, b.number, b.title, b.state FROM project_task_dep d JOIN project_task b ON b.id = d.blocked_by_id WHERE d.task_id = $1 ORDER BY b.number", [taskId]);
    const b = await tx.query("SELECT t.id, t.number, t.title, t.state FROM project_task_dep d JOIN project_task t ON t.id = d.task_id WHERE d.blocked_by_id = $1 ORDER BY t.number", [taskId]);
    return { waitingFor: w.rows as TaskLink[], blocking: b.rows as TaskLink[] };
  });
}

/** Make a task wait for another one of the same project. A loop (A waits for B, B waits for A, even through other tasks) is refused. */
export async function addDependency(ctx: Ctx, taskId: string, waitsForId: string): Promise<void> {
  if (taskId === waitsForId) throw new UserError("A task can't wait for itself.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, TASK, "write", taskId);
    const t = await getRow<{ project_id: string; state: string }>(tx, ctx, catalogue, TASK, taskId);
    const o = await getRow<{ project_id: string }>(tx, ctx, catalogue, TASK, waitsForId);
    if (t.project_id !== o.project_id) throw new UserError("A task can only wait for a task of the same project.");
    if (t.state === "cancelled") throw new UserError("This task was cancelled.");
    // Would the other task, through what it already waits for, end up waiting for this one?
    const loop = await tx.query(
      `WITH RECURSIVE up AS (SELECT blocked_by_id AS id FROM project_task_dep WHERE task_id = $1 UNION SELECT d.blocked_by_id FROM project_task_dep d JOIN up ON d.task_id = up.id)
       SELECT 1 FROM up WHERE id = $2 LIMIT 1`,
      [waitsForId, taskId],
    );
    if (loop.rowCount) throw new UserError("That would make the tasks wait for each other.");
    await tx.query("INSERT INTO project_task_dep (tenant_id, task_id, blocked_by_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [ctx.tenantId, taskId, waitsForId]);
  });
}

export async function removeDependency(ctx: Ctx, taskId: string, waitsForId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, TASK, "write", taskId);
    await tx.query("DELETE FROM project_task_dep WHERE task_id = $1 AND blocked_by_id = $2", [taskId, waitsForId]);
  });
}

// ---------------------------------------------------------------- milestones

export interface Milestone { id: string; project_id: string; name: string; due_date: string | null; reached_at: string | null; tasks: number; done: number; late: boolean }

export async function listMilestones(ctx: Ctx, projectId: string): Promise<Milestone[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, PROJECT, projectId);
    const { rows } = await tx.query(
      `SELECT m.id, m.project_id, m.name, m.due_date::text, m.reached_at::text,
              (SELECT count(*)::int FROM project_task t WHERE t.milestone_id = m.id AND t.state <> 'cancelled') AS tasks,
              (SELECT count(*)::int FROM project_task t WHERE t.milestone_id = m.id AND t.state = 'done') AS done,
              (m.reached_at IS NULL AND m.due_date IS NOT NULL AND m.due_date < current_date) AS late
         FROM project_milestone m WHERE m.project_id = $1 ORDER BY m.due_date NULLS LAST, m.name`,
      [projectId],
    );
    return rows as Milestone[];
  });
}

const msInput = z.object({
  id: z.string().uuid().optional(),
  projectId: z.string().uuid(),
  name: z.string().trim().min(1, "Name the milestone.").max(120),
  dueDate: z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional(),
});

export async function saveMilestone(ctx: Ctx, raw: z.input<typeof msInput>): Promise<Milestone> {
  const d = check(msInput, raw, UserError);
  const id = await withTenant(ctx.tenantId, async (tx) => {
    const v = { name: d.name, due_date: d.dueDate ?? null };
    const m = d.id ? await updateRow<{ id: string }>(tx, ctx, catalogue, MILESTONE, d.id, v) : await insertRow<{ id: string }>(tx, ctx, catalogue, MILESTONE, { ...v, project_id: d.projectId });
    return m.id;
  }).catch((e) => { if (uniqueViolation(e) !== null) throw new UserError("That project already has a milestone with that name."); throw e; });
  return (await listMilestones(ctx, d.projectId)).find((m) => m.id === id)!;
}

export async function setMilestoneReached(ctx: Ctx, id: string, reached: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await updateRow(tx, ctx, catalogue, MILESTONE, id, { reached_at: reached ? new Date().toISOString() : null });
  });
}

/** Deleting a milestone keeps its tasks; they just stop belonging to it. */
export async function deleteMilestone(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, MILESTONE, id);
    await tx.query("UPDATE project_task SET milestone_id = NULL WHERE milestone_id = $1", [id]);
    await deleteRow(tx, ctx, catalogue, MILESTONE, id);
  });
}

export async function setTaskMilestone(ctx: Ctx, taskId: string, milestoneId: string | null): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const t = await getRow<{ project_id: string }>(tx, ctx, catalogue, TASK, taskId);
    if (milestoneId) {
      const m = await getRow<{ project_id: string }>(tx, ctx, catalogue, MILESTONE, milestoneId);
      if (m.project_id !== t.project_id) throw new UserError("Choose a milestone of the same project.");
    }
    await updateRow(tx, ctx, catalogue, TASK, taskId, { milestone_id: milestoneId });
  });
}
