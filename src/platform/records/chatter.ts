import type { Catalogue } from "../modules/catalogue";
import { withTenant } from "../db/tx";
import { UserError } from "../errors";
import type { Tx } from "../db/pool";
import { assertCan, ForbiddenError, scopedWhere, type Ctx } from "../security/authorize";

/** Conversation on a record is open to anyone who may read that record (same permission, outlet scope and record rules). */
async function assertCanRead(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, recordId: string): Promise<void> {
  const table = cat.entityTable(entity);
  if (!table) throw new UserError("That kind of record doesn't exist.");
  await assertCan(tx, ctx, cat, entity, "read");
  const where = await scopedWhere(tx, ctx, cat, entity, "read", 2);
  const r = await tx.query(`SELECT 1 FROM "${table}" WHERE id = $1 AND ${where.sql}`, [recordId, ...where.params]);
  if (r.rowCount !== 1) throw new ForbiddenError(entity, "read");
}

export const ACTIVITY_KINDS = ["todo", "call", "email", "meeting", "upload"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface TimelineItem {
  kind: "note" | "change";
  at: string;
  who: string | null;
  /** Note text, or the audit action for a change. */
  text: string;
}
export interface ActivityRow {
  id: string;
  kind: ActivityKind;
  summary: string;
  due_on: string;
  assignee_id: string;
  assignee: string | null;
  mine: boolean;
  late: boolean;
}

/** Notes and changes on one record, newest first. Reading needs permission to read the record itself. */
export async function timeline(ctx: Ctx, cat: Catalogue, entity: string, recordId: string): Promise<TimelineItem[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanRead(tx, ctx, cat, entity, recordId);
    const r = await tx.query(
      `SELECT * FROM (
         SELECT 'note' AS kind, n.created_at AS at, u.name AS who, n.body AS text
           FROM record_note n LEFT JOIN app_user u ON u.id = n.author_id WHERE n.entity = $1 AND n.record_id = $2
         UNION ALL
         SELECT 'change', a.at, u.name, a.action
           FROM audit_log a LEFT JOIN app_user u ON u.id = a.actor_id WHERE a.entity_id = $2::text
       ) x ORDER BY at DESC LIMIT 60`,
      [entity, recordId],
    );
    return r.rows.map((x) => ({ kind: x.kind, at: new Date(x.at).toISOString(), who: x.who, text: x.text }));
  });
}

export async function addNote(ctx: Ctx, cat: Catalogue, input: { entity: string; recordId: string; body: string }): Promise<void> {
  const body = input.body.trim();
  if (!body) throw new UserError("Write something first.");
  if (body.length > 5000) throw new UserError("That note is too long (5000 characters at most).");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanRead(tx, ctx, cat, input.entity, input.recordId);
    await tx.query("INSERT INTO record_note (tenant_id, entity, record_id, body, author_id) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, input.entity, input.recordId, body, ctx.userId]);
  });
}

export async function openActivities(ctx: Ctx, cat: Catalogue, entity: string, recordId: string): Promise<ActivityRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanRead(tx, ctx, cat, entity, recordId);
    const r = await tx.query(
      `SELECT a.id, a.kind, a.summary, a.due_on::text AS due_on, a.assignee_id, u.name AS assignee, a.due_on < current_date AS late
         FROM record_activity a LEFT JOIN app_user u ON u.id = a.assignee_id
        WHERE a.entity = $1 AND a.record_id = $2 AND a.done_at IS NULL ORDER BY a.due_on, a.created_at`,
      [entity, recordId],
    );
    return r.rows.map((x) => ({ ...x, mine: x.assignee_id === ctx.userId }));
  });
}

export async function scheduleActivity(ctx: Ctx, cat: Catalogue, input: ActivityInput): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => scheduleActivityTx(tx, ctx, cat, input));
}

export interface ActivityInput { entity: string; recordId: string; kind: string; summary: string; dueOn: string; assigneeId?: string }

/** The same, inside a transaction the caller already holds, so several activities (a plan) commit together. */
export async function scheduleActivityTx(tx: Tx, ctx: Ctx, cat: Catalogue, input: ActivityInput): Promise<void> {
  const kind = ACTIVITY_KINDS.find((k) => k === input.kind);
  if (!kind) throw new UserError("Choose what kind of activity this is.");
  const summary = input.summary.trim();
  if (!summary) throw new UserError("Say what needs doing.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueOn)) throw new UserError("Pick a due date.");
  await assertCanRead(tx, ctx, cat, input.entity, input.recordId);
  const assignee = input.assigneeId || ctx.userId;
  const ok = await tx.query("SELECT 1 FROM app_user WHERE id = $1 AND is_active", [assignee]);
  if (ok.rowCount !== 1) throw new UserError("That person can't be found.");
  await tx.query(
    "INSERT INTO record_activity (tenant_id, entity, record_id, kind, summary, due_on, assignee_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [ctx.tenantId, input.entity, input.recordId, kind, summary.slice(0, 300), input.dueOn, assignee, ctx.userId],
  );
}

/** Tick an activity off. Only the person it is assigned to, or whoever planned it, may. */
export async function completeActivity(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const r = await tx.query("UPDATE record_activity SET done_at = now(), done_by = $2 WHERE id = $1 AND done_at IS NULL AND (assignee_id = $2 OR created_by = $2) RETURNING id", [id, ctx.userId]);
    if (r.rowCount !== 1) throw new UserError("That activity is already done, or it belongs to someone else.");
  });
}

export interface MyActivity extends ActivityRow {
  entity: string;
  record_id: string;
  record_label: string | null;
  planner: string | null;
}

/** Best name for a record of any kind: the first of number, name, title, subject or sku that the table has. */
async function recordLabels(tx: Tx, cat: Catalogue, items: { entity: string; record_id: string }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byEntity = new Map<string, string[]>();
  for (const i of items) byEntity.set(i.entity, [...(byEntity.get(i.entity) ?? []), i.record_id]);
  for (const [entity, ids] of byEntity) {
    const table = cat.entityTable(entity);
    if (!table) continue;
    const cols = (await tx.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1", [table])).rows.map((r) => r.column_name as string);
    const pick = ["number", "name", "title", "subject", "sku"].filter((c) => cols.includes(c));
    if (!pick.length) continue;
    const r = await tx.query(`SELECT id, COALESCE(${pick.map((c) => `NULLIF("${c}"::text, '')`).join(", ")}) AS label FROM "${table}" WHERE id = ANY($1::uuid[])`, [ids]);
    for (const x of r.rows) out.set(`${entity}:${x.id}`, x.label as string);
  }
  return out;
}

/**
 * Everything planned across all records: what is assigned to me (the default) or what I planned for others.
 * A row only shows if I can still read its record, so planning something on a record never leaks it.
 */
export async function myActivities(ctx: Ctx, cat: Catalogue, scope: "mine" | "planned" = "mine"): Promise<MyActivity[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const r = await tx.query(
      `SELECT a.id, a.entity, a.record_id, a.kind, a.summary, a.due_on::text AS due_on, a.assignee_id, u.name AS assignee, p.name AS planner, a.due_on < current_date AS late
         FROM record_activity a LEFT JOIN app_user u ON u.id = a.assignee_id LEFT JOIN app_user p ON p.id = a.created_by
        WHERE a.done_at IS NULL AND ${scope === "mine" ? "a.assignee_id = $1" : "a.created_by = $1 AND a.assignee_id <> $1"}
        ORDER BY a.due_on, a.created_at LIMIT 300`,
      [ctx.userId],
    );
    const rows: MyActivity[] = [];
    for (const x of r.rows) {
      try {
        await assertCanRead(tx, ctx, cat, x.entity, x.record_id);
        rows.push({ ...x, mine: x.assignee_id === ctx.userId, record_label: null });
      } catch {
        // Not allowed to see that record any more: leave it out.
      }
    }
    const labels = await recordLabels(tx, cat, rows);
    return rows.map((x) => ({ ...x, record_label: labels.get(`${x.entity}:${x.record_id}`) ?? null }));
  });
}
