import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ALERT = "quality.alert";
export type AlertStage = "new" | "in_progress" | "solved";
export interface Alert {
  id: string; number: string; title: string; description: string | null; product_id: string | null; lot_code: string | null; check_id: string | null; priority: number; stage: AlertStage;
  assigned_to: string | null; root_cause: string | null; corrective_action: string | null; preventive_action: string | null; created_by: string; created_at: string; updated_at: string; solved_at: string | null;
}
export interface AlertRow extends Alert { product_name: string | null; assignee_name: string | null }

/** A check just failed: raise an alert for it (once), so the problem has an owner and a way to be closed. Runs inside the check's transaction. */
export async function raiseForFailedCheckTx(tx: Tx, ctx: Ctx, checkId: string): Promise<void> {
  const c = (await tx.query(
    "SELECT c.id, c.note, c.ref_label, c.ref_type, p.name AS product_name, c.product_id, q.name AS point_name FROM q_check c JOIN product p ON p.id = c.product_id JOIN q_point q ON q.id = c.point_id WHERE c.id = $1",
    [checkId],
  )).rows[0];
  if (!c) return;
  // Checked again and failed again: the alert already there stays, and no number is spent on a second one.
  if ((await tx.query("SELECT 1 FROM q_alert WHERE check_id = $1", [checkId])).rowCount) return;
  await tx.query(
    "INSERT INTO q_alert (tenant_id, number, title, description, product_id, check_id, priority, created_by) VALUES ($1,$2,$3,$4,$5,$6,2,$7)",
    [ctx.tenantId, await nextNumber(tx, ctx.tenantId, "quality.alert", "QA"), `Failed check: ${c.point_name} (${c.product_name})`.slice(0, 160), [c.note, c.ref_label ? `Found on ${c.ref_label}.` : null].filter(Boolean).join(" ") || null, c.product_id, checkId, ctx.userId],
  );
}

const alertInput = z.object({
  title: z.string().trim().min(1, "Say what the problem is.").max(160),
  description: z.string().trim().max(2000).optional().transform((v) => (v === undefined ? undefined : v || null)),
  productId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  lotCode: z.string().trim().max(60).optional().transform((v) => (v === undefined ? undefined : v || null)),
  priority: z.coerce.number().int().min(0).max(3).default(1),
  assignedTo: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
});
export type AlertInput = z.input<typeof alertInput>;

export async function createAlert(ctx: Ctx, raw: AlertInput): Promise<Alert> {
  const d = check(alertInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALERT, "create");
    return insertRow<Alert>(tx, ctx, catalogue, ALERT, {
      number: await nextNumber(tx, ctx.tenantId, "quality.alert", "QA"), title: d.title, description: d.description, product_id: d.productId ?? null, lot_code: d.lotCode, priority: d.priority, assigned_to: d.assignedTo ?? null, created_by: ctx.userId,
    });
  });
}

const changeInput = alertInput.partial().extend({
  rootCause: z.string().trim().max(1000).optional().transform((v) => (v === undefined ? undefined : v || null)),
  correctiveAction: z.string().trim().max(1000).optional().transform((v) => (v === undefined ? undefined : v || null)),
  preventiveAction: z.string().trim().max(1000).optional().transform((v) => (v === undefined ? undefined : v || null)),
});

/** Change what is known about an alert. Solved alerts are reopened first, so what was concluded is not rewritten by accident. */
export async function updateAlert(ctx: Ctx, id: string, raw: z.input<typeof changeInput>): Promise<Alert> {
  const d = check(changeInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Alert>(tx, ctx, catalogue, ALERT, id);
    if (cur.stage === "solved") throw new UserError("This alert is solved. Reopen it to change it.");
    const v: Record<string, unknown> = {};
    if (d.title !== undefined) v.title = d.title;
    if (d.description !== undefined) v.description = d.description;
    if (d.productId !== undefined) v.product_id = d.productId;
    if (d.lotCode !== undefined) v.lot_code = d.lotCode;
    if (d.priority !== undefined) v.priority = d.priority;
    if (d.assignedTo !== undefined) v.assigned_to = d.assignedTo;
    if (d.rootCause !== undefined) v.root_cause = d.rootCause;
    if (d.correctiveAction !== undefined) v.corrective_action = d.correctiveAction;
    if (d.preventiveAction !== undefined) v.preventive_action = d.preventiveAction;
    // Taking an alert on moves it out of "new".
    if (d.assignedTo && cur.stage === "new") v.stage = "in_progress";
    return updateRow<Alert>(tx, ctx, catalogue, ALERT, id, v);
  });
}

/** Move an alert along. Solving needs the cause and what was done about it written down. Reopening clears the solved date. */
export async function setAlertStage(ctx: Ctx, id: string, stage: AlertStage): Promise<Alert> {
  if (!["new", "in_progress", "solved"].includes(stage)) throw new UserError("Choose a stage.");
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Alert>(tx, ctx, catalogue, ALERT, id);
    if (stage === "solved") {
      if (!cur.root_cause?.trim()) throw new UserError("Write down the root cause before solving the alert.");
      if (!cur.corrective_action?.trim()) throw new UserError("Write down what was done about it before solving the alert.");
    }
    return updateRow<Alert>(tx, ctx, catalogue, ALERT, id, { stage, solved_at: stage === "solved" ? new Date().toISOString() : null });
  });
}

export async function deleteAlert(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, ALERT, id));
}

export interface AlertFilter { id?: string; stages?: AlertStage[]; mine?: boolean; q?: string; page?: number; pageSize?: number }

export async function listAlerts(ctx: Ctx, f: AlertFilter = {}): Promise<{ rows: AlertRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALERT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ALERT, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`a.id = $${params.push(f.id)}`);
    if (f.stages?.length) w.push(`a.stage = ANY($${params.push(f.stages)}::text[])`);
    if (f.mine) w.push(`a.assigned_to = $${params.push(ctx.userId)}`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(a.number ILIKE ${q} OR a.title ILIKE ${q} OR p.name ILIKE ${q} OR a.lot_code ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM q_alert WHERE ${scope.sql}) a LEFT JOIN product p ON p.id = a.product_id LEFT JOIN app_user u ON u.id = a.assigned_to`;
    const rows = await tx.query(
      `SELECT a.id, a.number, a.title, a.description, a.product_id, a.lot_code, a.check_id, a.priority, a.stage, a.assigned_to, a.root_cause, a.corrective_action, a.preventive_action, a.created_by, a.created_at::text, a.updated_at::text, a.solved_at::text,
              p.name AS product_name, u.name AS assignee_name
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY (a.stage = 'solved'), a.priority DESC, a.created_at DESC, a.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as AlertRow[], total: total.rows[0].n };
  });
}

export async function getAlert(ctx: Ctx, id: string): Promise<AlertRow> {
  const r = (await listAlerts(ctx, { id, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That alert isn't available.");
  return r;
}

export async function alertCounts(ctx: Ctx): Promise<{ new: number; in_progress: number; solved30: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALERT, "read");
    const r = (await tx.query("SELECT count(*) FILTER (WHERE stage = 'new')::int AS n, count(*) FILTER (WHERE stage = 'in_progress')::int AS p, count(*) FILTER (WHERE stage = 'solved' AND solved_at > now() - interval '30 days')::int AS s FROM q_alert")).rows[0];
    return { new: r.n, in_progress: r.p, solved30: r.s };
  });
}
