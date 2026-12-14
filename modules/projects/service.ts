import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertRowAccess, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { openBlockersTx } from "./planning";

const PROJECT = "projects.project";
const TASK = "projects.task";
const STAGE = "projects.stage";
const TIME = "projects.timesheet";

export interface Stage { id: string; name: string; seq: number; is_done: boolean; color: string | null }
export interface Project {
  id: string; number: string; name: string; customer_id: string | null; manager_id: string | null; description: string | null; state: "active" | "closed";
  start_date: string | null; end_date: string | null; billable: boolean; hourly_rate: string; allocated_hours: string | null; created_by: string; created_at: string; updated_at: string;
}
export interface Task {
  id: string; project_id: string; number: string; title: string; description: string | null; stage_id: string; priority: number; assignee_id: string | null; deadline: string | null;
  planned_hours: string | null; state: "open" | "done" | "cancelled"; parent_id: string | null; milestone_id: string | null; created_by: string; created_at: string; updated_at: string;
}
export interface TaskRow extends Task { milestone_name: string | null; project_name: string; stage_name: string; assignee_name: string | null; hours_logged: string; overdue: boolean }
export interface TimeLine { id: string; project_id: string; task_id: string | null; user_id: string; work_date: string; hours: string; description: string | null; billable: boolean; invoice_id: string | null; created_at: string }
export interface TimeRow extends TimeLine { project_name: string; task_title: string | null; user_name: string }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That name is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by tasks or hours. Close or move them first.");
  throw err;
};
const text = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional();
const optId = z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional();
const optDate = z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional();
const hoursField = decimal({ int: 8, frac: 2, message: "Enter hours like 1.5 (up to 2 decimals)." });
const optHours = z.union([hoursField, z.literal(""), z.null()]).transform((v) => (v === "" || v === null ? null : v)).optional();
const money = decimal({ int: 16, frac: 2, message: "Enter an amount like 1500.00." });

// ---------------------------------------------------------------- stages

export const listStages = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, STAGE, "read");
    return (await tx.query("SELECT id, name, seq, is_done, color FROM project_stage ORDER BY seq, name")).rows as Stage[];
  });

export async function saveStage(ctx: Ctx, input: { id?: string; name: string; seq?: number; isDone?: boolean; color?: string | null }): Promise<Stage> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a stage name.").max(60), seq: z.number().int().min(0).max(10000).optional(), isDone: z.boolean().optional(), color: z.preprocess((v) => (v === "" ? null : v), z.enum(["primary", "info", "ok", "warn", "bad", "accent", "neutral"]).nullable()).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const vals = { name: d.name, ...(d.seq !== undefined ? { seq: d.seq } : {}), ...(d.isDone !== undefined ? { is_done: d.isDone } : {}), ...(d.color !== undefined ? { color: d.color } : {}) };
    if (d.id) return updateRow<Stage>(tx, ctx, catalogue, STAGE, d.id, vals);
    const next = (await tx.query("SELECT COALESCE(max(seq), 0) + 10 AS n FROM project_stage")).rows[0].n;
    return insertRow<Stage>(tx, ctx, catalogue, STAGE, { seq: next, ...vals });
  }).catch(friendly);
}

export async function deleteStage(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, STAGE, "delete", id);
    if ((await tx.query("SELECT 1 FROM project_task WHERE stage_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("Tasks are still in this stage. Move them first.");
    await deleteRow(tx, ctx, catalogue, STAGE, id);
  }).catch(friendly);
}

// ---------------------------------------------------------------- projects

const projectInput = z.object({
  name: z.string().trim().min(1, "Give the project a name.").max(200),
  customerId: optId,
  managerId: optId,
  description: text(4000),
  startDate: optDate,
  endDate: optDate,
  billable: z.boolean().optional(),
  hourlyRate: money.optional(),
  allocatedHours: optHours,
});
export type ProjectInput = z.input<typeof projectInput>;

function projectColumns(d: z.output<typeof projectInput>): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("name", d.name); set("customer_id", d.customerId); set("manager_id", d.managerId); set("description", d.description); set("start_date", d.startDate); set("end_date", d.endDate);
  set("billable", d.billable); set("hourly_rate", d.hourlyRate); set("allocated_hours", d.allocatedHours);
  return c;
}

export async function createProject(ctx: Ctx, raw: ProjectInput): Promise<Project> {
  const d = check(projectInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) =>
    insertRow<Project>(tx, ctx, catalogue, PROJECT, { manager_id: ctx.userId, ...projectColumns(d), number: await nextNumber(tx, ctx.tenantId, "projects.project", "PRJ"), created_by: ctx.userId }),
  ).catch(friendly);
}

export async function updateProject(ctx: Ctx, id: string, raw: Partial<ProjectInput>): Promise<Project> {
  const d = check(projectInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Project>(tx, ctx, catalogue, PROJECT, id);
    if (cur.state === "closed") throw new UserError("This project is closed. Reopen it to change it.");
    const vals = projectColumns(d as z.output<typeof projectInput>);
    return Object.keys(vals).length ? updateRow<Project>(tx, ctx, catalogue, PROJECT, id, vals) : cur;
  }).catch(friendly);
}

export async function setProjectState(ctx: Ctx, id: string, state: "active" | "closed"): Promise<Project> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Project>(tx, ctx, catalogue, PROJECT, id);
    if (cur.state === state) throw new UserError(state === "closed" ? "This project is already closed." : "This project is already open.");
    return updateRow<Project>(tx, ctx, catalogue, PROJECT, id, { state });
  });
}

export async function deleteProject(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, PROJECT, "delete", id);
    if ((await tx.query("SELECT 1 FROM project_task WHERE project_id = $1 UNION ALL SELECT 1 FROM timesheet_line WHERE project_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("This project has tasks or hours. Close it instead of deleting it.");
    await deleteRow(tx, ctx, catalogue, PROJECT, id);
  }).catch(friendly);
}

export interface ProjectRow extends Project {
  customer_name: string | null; manager_name: string | null; open_tasks: number; done_tasks: number; hours_logged: string; unbilled_hours: string; unbilled_amount: string;
}

export async function listProjects(ctx: Ctx, f: { id?: string; q?: string; state?: "active" | "closed"; mine?: boolean; customerId?: string; page?: number; pageSize?: number } = {}): Promise<{ rows: ProjectRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROJECT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, PROJECT, "read");
    const params: unknown[] = [...scope.params];
    const w: string[] = ["TRUE"];
    if (f.id) w.push(`p.id = $${params.push(f.id)}`);
    if (f.state) w.push(`p.state = $${params.push(f.state)}`);
    if (f.mine) w.push(`p.manager_id = $${params.push(ctx.userId)}`);
    if (f.customerId) w.push(`p.customer_id = $${params.push(f.customerId)}`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(p.name ILIKE ${q} OR p.number ILIKE ${q} OR c.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM project WHERE ${scope.sql}) p LEFT JOIN party c ON c.id = p.customer_id LEFT JOIN app_user u ON u.id = p.manager_id`;
    const rows = await tx.query(
      `SELECT p.id, p.number, p.name, p.customer_id, p.manager_id, p.description, p.state, p.start_date::text, p.end_date::text, p.billable, p.hourly_rate::text, p.allocated_hours::text, p.created_by, p.created_at::text, p.updated_at::text,
              c.name AS customer_name, u.name AS manager_name,
              (SELECT count(*)::int FROM project_task t WHERE t.project_id = p.id AND t.state = 'open') AS open_tasks,
              (SELECT count(*)::int FROM project_task t WHERE t.project_id = p.id AND t.state = 'done') AS done_tasks,
              (SELECT COALESCE(sum(hours), 0)::numeric(12,2)::text FROM timesheet_line l WHERE l.project_id = p.id) AS hours_logged,
              (SELECT COALESCE(sum(hours), 0)::numeric(12,2)::text FROM timesheet_line l WHERE l.project_id = p.id AND l.billable AND l.invoice_id IS NULL) AS unbilled_hours,
              (SELECT COALESCE(sum(round(hours * p.hourly_rate, 2)), 0)::numeric(20,2)::text FROM timesheet_line l WHERE l.project_id = p.id AND l.billable AND l.invoice_id IS NULL) AS unbilled_amount
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY p.state, p.created_at DESC, p.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as ProjectRow[], total: total.rows[0].n };
  });
}

export async function getProject(ctx: Ctx, id: string): Promise<ProjectRow> {
  const r = (await listProjects(ctx, { id, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That project doesn't exist.");
  return r;
}

// ---------------------------------------------------------------- tasks

const taskInput = z.object({
  projectId: uuid("Choose a project."),
  title: z.string().trim().min(1, "Give the task a title.").max(300),
  description: text(4000),
  stageId: optId,
  priority: z.number().int().min(0).max(3).optional(),
  assigneeId: optId,
  deadline: optDate,
  plannedHours: optHours,
  parentId: optId,
});
export type TaskInput = z.input<typeof taskInput>;

function taskColumns(d: Partial<z.output<typeof taskInput>>): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("title", d.title); set("description", d.description); set("stage_id", d.stageId); set("priority", d.priority); set("assignee_id", d.assigneeId); set("deadline", d.deadline); set("planned_hours", d.plannedHours); set("parent_id", d.parentId);
  return c;
}

async function firstStage(tx: Tx): Promise<string> {
  const s = (await tx.query("SELECT id FROM project_stage ORDER BY seq, name LIMIT 1")).rows[0];
  if (!s) throw new UserError("Add a task stage first (Projects → Setup).");
  return s.id as string;
}

export async function createTask(ctx: Ctx, raw: TaskInput): Promise<Task> {
  const d = check(taskInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const project = await getRow<Project>(tx, ctx, catalogue, PROJECT, d.projectId);
    if (project.state !== "active") throw new UserError("This project is closed. Reopen it to add tasks.");
    if (d.parentId) {
      const parent = (await tx.query("SELECT project_id FROM project_task WHERE id = $1", [d.parentId])).rows[0];
      if (!parent || parent.project_id !== d.projectId) throw new UserError("A sub-task must belong to the same project as its parent.");
    }
    const stageId = d.stageId ?? (await firstStage(tx));
    const stage = (await tx.query("SELECT is_done FROM project_stage WHERE id = $1", [stageId])).rows[0];
    if (!stage) throw new UserError("That stage doesn't exist.");
    return insertRow<Task>(tx, ctx, catalogue, TASK, { ...taskColumns(d), project_id: d.projectId, stage_id: stageId, state: stage.is_done ? "done" : "open", number: await nextNumber(tx, ctx.tenantId, "projects.task", "T"), created_by: ctx.userId });
  }).catch(friendly);
}

/** Change some fields. A stage marked done finishes the task; moving it back to any other stage reopens it. */
export async function updateTask(ctx: Ctx, id: string, raw: Partial<Omit<TaskInput, "projectId">>): Promise<Task> {
  const d = check(taskInput.omit({ projectId: true }).partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Task>(tx, ctx, catalogue, TASK, id);
    if (cur.state === "cancelled") throw new UserError("This task was cancelled. Reopen it to change it.");
    const vals = taskColumns(d);
    if (d.stageId) {
      const st = (await tx.query("SELECT is_done FROM project_stage WHERE id = $1", [d.stageId])).rows[0];
      if (!st) throw new UserError("That stage doesn't exist.");
      vals.state = st.is_done ? "done" : "open";
      if (st.is_done && cur.state !== "done") {
        const blockers = await openBlockersTx(tx, id);
        if (blockers.length) throw new UserError(`Finish ${blockers.join(", ")} first: this task is waiting for ${blockers.length === 1 ? "it" : "them"}.`);
      }
    }
    if (d.parentId) {
      if (d.parentId === id) throw new UserError("A task can't be its own parent.");
      const parent = (await tx.query("SELECT project_id FROM project_task WHERE id = $1", [d.parentId])).rows[0];
      if (!parent || parent.project_id !== cur.project_id) throw new UserError("A sub-task must belong to the same project as its parent.");
    }
    return Object.keys(vals).length ? updateRow<Task>(tx, ctx, catalogue, TASK, id, vals) : cur;
  }).catch(friendly);
}

export async function moveTask(ctx: Ctx, id: string, stageId: string): Promise<Task> {
  return updateTask(ctx, id, { stageId });
}

export async function cancelTask(ctx: Ctx, id: string): Promise<Task> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Task>(tx, ctx, catalogue, TASK, id);
    if (cur.state === "cancelled") throw new UserError("This task is already cancelled.");
    return updateRow<Task>(tx, ctx, catalogue, TASK, id, { state: "cancelled" });
  });
}

export async function reopenTask(ctx: Ctx, id: string): Promise<Task> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Task>(tx, ctx, catalogue, TASK, id);
    if (cur.state === "open") throw new UserError("This task is already open.");
    const first = await firstStage(tx);
    return updateRow<Task>(tx, ctx, catalogue, TASK, id, { state: "open", stage_id: (await tx.query("SELECT is_done FROM project_stage WHERE id = $1", [cur.stage_id])).rows[0]?.is_done ? first : cur.stage_id });
  });
}

export async function deleteTask(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, TASK, "delete", id);
    if ((await tx.query("SELECT 1 FROM timesheet_line WHERE task_id = $1 UNION ALL SELECT 1 FROM project_task WHERE parent_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("This task has hours or sub-tasks. Cancel it instead of deleting it.");
    await deleteRow(tx, ctx, catalogue, TASK, id);
  }).catch(friendly);
}

export interface TaskFilter { id?: string; q?: string; projectId?: string; stageId?: string; states?: Task["state"][]; assigneeId?: string; mine?: boolean; unassigned?: boolean; overdue?: boolean; priority?: number; parentId?: string; page?: number; pageSize?: number; sort?: "recent" | "deadline" | "priority" }

export async function listTasks(ctx: Ctx, f: TaskFilter = {}): Promise<{ rows: TaskRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TASK, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TASK, "read");
    const params: unknown[] = [...scope.params];
    const w: string[] = ["TRUE"];
    if (f.id) w.push(`t.id = $${params.push(f.id)}`);
    if (f.projectId) w.push(`t.project_id = $${params.push(f.projectId)}`);
    if (f.stageId) w.push(`t.stage_id = $${params.push(f.stageId)}`);
    if (f.states?.length) w.push(`t.state = ANY($${params.push(f.states)}::text[])`);
    if (f.assigneeId) w.push(`t.assignee_id = $${params.push(f.assigneeId)}`);
    if (f.mine) w.push(`t.assignee_id = $${params.push(ctx.userId)}`);
    if (f.unassigned) w.push("t.assignee_id IS NULL");
    if (f.overdue) w.push("t.state = 'open' AND t.deadline < current_date");
    if (f.priority !== undefined) w.push(`t.priority >= $${params.push(f.priority)}`);
    if (f.parentId) w.push(`t.parent_id = $${params.push(f.parentId)}`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(t.title ILIKE ${q} OR t.number ILIKE ${q} OR p.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 500);
    const order = f.sort === "deadline" ? "t.deadline ASC NULLS LAST" : f.sort === "priority" ? "t.priority DESC, t.deadline ASC NULLS LAST" : "t.created_at DESC";
    const src = `(SELECT * FROM project_task WHERE ${scope.sql}) t JOIN project p ON p.id = t.project_id JOIN project_stage s ON s.id = t.stage_id LEFT JOIN app_user u ON u.id = t.assignee_id`;
    const rows = await tx.query(
      `SELECT t.id, t.project_id, t.number, t.title, t.description, t.stage_id, t.priority, t.assignee_id, t.deadline::text, t.planned_hours::text, t.state, t.parent_id, t.milestone_id, t.created_by, t.created_at::text, t.updated_at::text,
              (SELECT m.name FROM project_milestone m WHERE m.id = t.milestone_id) AS milestone_name, p.name AS project_name, s.name AS stage_name, u.name AS assignee_name,
              (SELECT COALESCE(sum(l.hours), 0)::numeric(12,2)::text FROM timesheet_line l WHERE l.task_id = t.id) AS hours_logged,
              (t.state = 'open' AND t.deadline < current_date) AS overdue
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY ${order}, t.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as TaskRow[], total: total.rows[0].n };
  });
}

export async function getTask(ctx: Ctx, id: string): Promise<TaskRow> {
  const r = (await listTasks(ctx, { id, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That task doesn't exist.");
  return r;
}

export interface BoardColumn { stage: Stage; tasks: TaskRow[]; hours: string }
/** Tasks of a project (or everyone's) by stage, open ones only, plus the hours logged on each column. */
export async function taskBoard(ctx: Ctx, f: TaskFilter = {}): Promise<BoardColumn[]> {
  const stages = await listStages(ctx);
  const { rows } = await listTasks(ctx, { ...f, states: ["open", "done"], pageSize: 500, sort: "priority" });
  return withTenant(ctx.tenantId, async (tx) => {
    const sums = await tx.query("SELECT t.stage_id, COALESCE(sum(l.hours), 0)::numeric(12,2)::text AS h FROM project_task t LEFT JOIN timesheet_line l ON l.task_id = t.id WHERE t.id = ANY($1::uuid[]) GROUP BY t.stage_id", [rows.map((r) => r.id)]).catch(() => ({ rows: [] as { stage_id: string; h: string }[] }));
    return stages.map((stage) => ({ stage, tasks: rows.filter((r) => r.stage_id === stage.id), hours: sums.rows.find((x) => x.stage_id === stage.id)?.h ?? "0.00" }));
  });
}

// ---------------------------------------------------------------- timesheets

const timeInput = z.object({
  projectId: uuid("Choose a project."),
  taskId: optId,
  workDate: isoDate,
  hours: hoursField.refine((v) => Number(v) > 0 && Number(v) <= 24, "Hours must be more than 0 and at most 24."),
  description: text(500),
  billable: z.boolean().optional(),
});
export type TimeInput = z.input<typeof timeInput>;

/** Log hours for yourself. The task, if given, must belong to the project; a person can't log more than 24 hours on one day. */
export async function logTime(ctx: Ctx, raw: TimeInput): Promise<TimeLine> {
  const d = check(timeInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TIME, "create");
    const project = await getRow<Project>(tx, ctx, catalogue, PROJECT, d.projectId);
    if (project.state !== "active") throw new UserError("This project is closed. Reopen it to log hours.");
    if (d.taskId) {
      const t = (await tx.query("SELECT project_id, state FROM project_task WHERE id = $1", [d.taskId])).rows[0];
      if (!t || t.project_id !== d.projectId) throw new UserError("That task doesn't belong to this project.");
      if (t.state === "cancelled") throw new UserError("That task was cancelled.");
    }
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`time:${ctx.userId}:${d.workDate}`]);
    const day = Number((await tx.query("SELECT COALESCE(sum(hours), 0)::numeric AS h FROM timesheet_line WHERE user_id = $1 AND work_date = $2::date", [ctx.userId, d.workDate])).rows[0].h);
    if (day + Number(d.hours) > 24) throw new UserError(`That would be more than 24 hours on ${d.workDate} (you already logged ${day}).`);
    return insertRow<TimeLine>(tx, ctx, catalogue, TIME, { project_id: d.projectId, task_id: d.taskId ?? null, user_id: ctx.userId, work_date: d.workDate, hours: d.hours, description: d.description ?? null, billable: d.billable ?? project.billable });
  }).catch(friendly);
}

export async function updateTime(ctx: Ctx, id: string, raw: Partial<Pick<TimeInput, "hours" | "description" | "billable" | "workDate">>): Promise<TimeLine> {
  const d = check(timeInput.pick({ hours: true, description: true, billable: true, workDate: true }).partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<TimeLine>(tx, ctx, catalogue, TIME, id);
    if (cur.invoice_id) throw new UserError("These hours were already invoiced and can't be changed.");
    const vals: Record<string, unknown> = {};
    if (d.hours !== undefined) vals.hours = d.hours;
    if (d.description !== undefined) vals.description = d.description;
    if (d.billable !== undefined) vals.billable = d.billable;
    if (d.workDate !== undefined) vals.work_date = d.workDate;
    if (vals.hours !== undefined || vals.work_date !== undefined) {
      const date = (vals.work_date as string) ?? cur.work_date;
      const others = Number((await tx.query("SELECT COALESCE(sum(hours), 0)::numeric AS h FROM timesheet_line WHERE user_id = $1 AND work_date = $2::date AND id <> $3", [cur.user_id, date, id])).rows[0].h);
      if (others + Number((vals.hours as string) ?? cur.hours) > 24) throw new UserError(`That would be more than 24 hours on ${date}.`);
    }
    return Object.keys(vals).length ? updateRow<TimeLine>(tx, ctx, catalogue, TIME, id, vals) : cur;
  }).catch(friendly);
}

export async function deleteTime(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<TimeLine>(tx, ctx, catalogue, TIME, id);
    if (cur.invoice_id) throw new UserError("These hours were already invoiced and can't be removed.");
    await deleteRow(tx, ctx, catalogue, TIME, id);
  });
}

export interface TimeFilter { projectId?: string; taskId?: string; userId?: string; mine?: boolean; from?: string; to?: string; unbilledOnly?: boolean; page?: number; pageSize?: number }

export async function listTime(ctx: Ctx, f: TimeFilter = {}): Promise<{ rows: TimeRow[]; total: number; hours: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TIME, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TIME, "read");
    const params: unknown[] = [...scope.params];
    const w: string[] = ["TRUE"];
    if (f.projectId) w.push(`l.project_id = $${params.push(f.projectId)}`);
    if (f.taskId) w.push(`l.task_id = $${params.push(f.taskId)}`);
    if (f.userId) w.push(`l.user_id = $${params.push(f.userId)}`);
    if (f.mine) w.push(`l.user_id = $${params.push(ctx.userId)}`);
    if (f.from) w.push(`l.work_date >= $${params.push(f.from)}::date`);
    if (f.to) w.push(`l.work_date <= $${params.push(f.to)}::date`);
    if (f.unbilledOnly) w.push("l.billable AND l.invoice_id IS NULL");
    const size = Math.min(f.pageSize ?? 50, 500);
    const src = `(SELECT * FROM timesheet_line WHERE ${scope.sql}) l JOIN project p ON p.id = l.project_id LEFT JOIN project_task t ON t.id = l.task_id JOIN app_user u ON u.id = l.user_id`;
    const rows = await tx.query(
      `SELECT l.id, l.project_id, l.task_id, l.user_id, l.work_date::text, l.hours::text, l.description, l.billable, l.invoice_id, l.created_at::text, p.name AS project_name, t.title AS task_title, u.name AS user_name
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY l.work_date DESC, l.created_at DESC, l.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const tot = await tx.query(`SELECT count(*)::int AS n, COALESCE(sum(l.hours), 0)::numeric(12,2)::text AS h FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as TimeRow[], total: tot.rows[0].n, hours: tot.rows[0].h };
  });
}

export interface WeekRow { project_id: string; project_name: string; task_id: string | null; task_title: string | null; days: string[]; total: string }
/** One person's week: a row per project and task, a column per day (Monday first), hours added up in the database. */
export async function weekGrid(ctx: Ctx, weekStart: string, userId?: string): Promise<{ days: string[]; rows: WeekRow[]; dayTotals: string[]; total: string }> {
  check(isoDate, weekStart, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TIME, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TIME, "read", 3);
    const who = userId ?? ctx.userId;
    const days = (await tx.query("SELECT to_char(d, 'YYYY-MM-DD') AS d FROM generate_series($1::date, $1::date + 6, interval '1 day') d", [weekStart])).rows.map((r) => r.d as string);
    const r = await tx.query(
      `SELECT l.project_id, p.name AS project_name, l.task_id, t.title AS task_title, l.work_date::text AS d, sum(l.hours)::numeric(12,2)::text AS h
         FROM (SELECT * FROM timesheet_line WHERE ${scope.sql}) l JOIN project p ON p.id = l.project_id LEFT JOIN project_task t ON t.id = l.task_id
        WHERE l.user_id = $1 AND l.work_date BETWEEN $2::date AND $2::date + 6 GROUP BY 1, 2, 3, 4, 5 ORDER BY p.name, t.title NULLS FIRST`,
      [who, weekStart, ...scope.params],
    );
    const rows = new Map<string, WeekRow>();
    for (const x of r.rows) {
      const key = `${x.project_id}|${x.task_id ?? ""}`;
      const row = rows.get(key) ?? { project_id: x.project_id, project_name: x.project_name, task_id: x.task_id, task_title: x.task_title, days: days.map(() => "0.00"), total: "0.00" };
      row.days[days.indexOf(x.d)] = x.h;
      rows.set(key, row);
    }
    const sum = async (vals: string[]) => (await tx.query("SELECT COALESCE(sum(x::numeric), 0)::numeric(12,2)::text AS t FROM unnest($1::text[]) x", [vals])).rows[0].t as string;
    for (const row of rows.values()) row.total = await sum(row.days);
    const list = [...rows.values()];
    const dayTotals: string[] = [];
    for (let i = 0; i < days.length; i++) dayTotals.push(await sum(list.map((x) => x.days[i]!)));
    return { days, rows: list, dayTotals, total: await sum(dayTotals) };
  });
}

export interface ProjectStats { hours_logged: string; billable_hours: string; unbilled_hours: string; unbilled_amount: string; planned_hours: string; allocated_hours: string | null; remaining_hours: string | null; progress: string | null }
export async function projectStats(ctx: Ctx, id: string): Promise<ProjectStats> {
  return withTenant(ctx.tenantId, async (tx) => {
    const p = await getRow<Project>(tx, ctx, catalogue, PROJECT, id);
    await assertCan(tx, ctx, catalogue, TIME, "read").catch(() => undefined);
    const r = (await tx.query(
      `SELECT COALESCE(sum(hours), 0)::numeric(12,2)::text AS h, COALESCE(sum(hours) FILTER (WHERE billable), 0)::numeric(12,2)::text AS bh,
              COALESCE(sum(hours) FILTER (WHERE billable AND invoice_id IS NULL), 0)::numeric(12,2)::text AS uh,
              COALESCE(sum(round(hours * $2::numeric, 2)) FILTER (WHERE billable AND invoice_id IS NULL), 0)::numeric(20,2)::text AS ua,
              (SELECT COALESCE(sum(planned_hours), 0)::numeric(12,2)::text FROM project_task WHERE project_id = $1 AND state <> 'cancelled') AS ph
         FROM timesheet_line WHERE project_id = $1`, [id, p.hourly_rate])).rows[0];
    const rem = p.allocated_hours ? (await tx.query("SELECT ($1::numeric - $2::numeric)::numeric(12,2)::text AS r, round($2::numeric * 100 / NULLIF($1::numeric, 0), 1)::text AS pr", [p.allocated_hours, r.h])).rows[0] : null;
    return { hours_logged: r.h, billable_hours: r.bh, unbilled_hours: r.uh, unbilled_amount: r.ua, planned_hours: r.ph, allocated_hours: p.allocated_hours, remaining_hours: rem?.r ?? null, progress: rem?.pr ?? null };
  });
}

export async function listAssignees(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROJECT, "read");
    return (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows;
  });
}


export type TaskReportBy = "project" | "stage" | "assignee" | "state";
export interface TaskReportRow { key: string; label: string; tasks: number; open: number; overdue: number; planned: string; logged: string }

/** Tasks added up by one dimension with planned and logged hours (the Tasks Analysis report). */
export async function taskReport(ctx: Ctx, by: TaskReportBy): Promise<TaskReportRow[]> {
  const expr = { project: "p.name", stage: "s.name", assignee: "COALESCE(u.name, '-')", state: "t.state" }[by];
  if (!expr) throw new UserError("Cannot group by that.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TASK, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TASK, "read");
    const { rows } = await tx.query(
      `SELECT ${expr} AS key, ${expr} AS label, count(*)::int AS tasks, count(*) FILTER (WHERE t.state = 'open')::int AS open,
              count(*) FILTER (WHERE t.state = 'open' AND t.deadline < current_date)::int AS overdue,
              COALESCE(sum(t.planned_hours), 0)::numeric(12,2)::text AS planned,
              COALESCE(sum((SELECT sum(l.hours) FROM timesheet_line l WHERE l.task_id = t.id)), 0)::numeric(12,2)::text AS logged
         FROM (SELECT * FROM project_task WHERE ${scope.sql}) t JOIN project p ON p.id = t.project_id JOIN project_stage s ON s.id = t.stage_id LEFT JOIN app_user u ON u.id = t.assignee_id
        GROUP BY 1 ORDER BY count(*) DESC, 1`,
      scope.params,
    );
    return rows as TaskReportRow[];
  });
}

export type TimeReportBy = "employee" | "project" | "task" | "billing";
export interface TimeReportRow { key: string; label: string; hours: string; billable: string; unbilled: string }

/** Hours added up by one dimension (the Timesheets reports). `days` limits to recent work. */
export async function timeReport(ctx: Ctx, f: { by: TimeReportBy; days?: number }): Promise<TimeReportRow[]> {
  const expr = { employee: "u.name", project: "p.name", task: "COALESCE(t.title, '-')", billing: "CASE WHEN l.billable THEN 'billable' ELSE 'non-billable' END" }[f.by];
  if (!expr) throw new UserError("Cannot group by that.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TIME, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TIME, "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `WHERE l.work_date > current_date - $${params.push(f.days)}::int` : "";
    const { rows } = await tx.query(
      `SELECT ${expr} AS key, ${expr} AS label, sum(l.hours)::numeric(12,2)::text AS hours,
              COALESCE(sum(l.hours) FILTER (WHERE l.billable), 0)::numeric(12,2)::text AS billable,
              COALESCE(sum(l.hours) FILTER (WHERE l.billable AND l.invoice_id IS NULL), 0)::numeric(12,2)::text AS unbilled
         FROM (SELECT * FROM timesheet_line WHERE ${scope.sql}) l JOIN project p ON p.id = l.project_id LEFT JOIN project_task t ON t.id = l.task_id JOIN app_user u ON u.id = l.user_id
         ${recent} GROUP BY 1 ORDER BY sum(l.hours) DESC, 1`,
      params,
    );
    return rows as TimeReportRow[];
  });
}
