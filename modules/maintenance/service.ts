import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, isoDate } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertRowAccess, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const EQUIP = "maintenance.equipment";
const REQ = "maintenance.request";

export type Stage = "new" | "in_progress" | "repaired" | "scrapped";
export interface Equipment { id: string; name: string; serial: string | null; category: string | null; place: string | null; responsible_id: string | null; purchased_on: string | null; warranty_until: string | null; is_active: boolean }
export interface EquipmentRow extends Equipment { responsible_name: string | null; open_requests: number; under_warranty: boolean }
export interface Plan { id: string; equipment_id: string; title: string; every_days: number; next_due: string; is_active: boolean }
export interface Request {
  id: string; number: string; equipment_id: string; equipment_name: string; title: string; description: string | null; kind: "corrective" | "preventive"; priority: number; stage: Stage;
  requested_by: string; requester_name: string; assignee_id: string | null; assignee_name: string | null; scheduled_for: string | null; hours: string | null; created_at: string; closed_at: string | null; overdue: boolean;
}

const friendly = (e: unknown): never => {
  if (uniqueViolation(e) !== null) throw new UserError("That name is already used.");
  if (pgCode(e) === "23503") throw new UserError("That is still used by requests.");
  throw e;
};

// ---------------------------------------------------------------- equipment

const eqInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Name the equipment.").max(120),
  serial: z.string().trim().max(80).optional().transform((v) => v || null),
  category: z.string().trim().max(60).optional().transform((v) => v || null),
  place: z.string().trim().max(120).optional().transform((v) => v || null),
  responsibleId: z.union([z.string().uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  purchasedOn: z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional(),
  warrantyUntil: z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional(),
  isActive: z.boolean().optional(),
});

export async function saveEquipment(ctx: Ctx, raw: z.input<typeof eqInput>): Promise<Equipment> {
  const d = check(eqInput, raw, UserError);
  const v = { name: d.name, serial: d.serial ?? null, category: d.category ?? null, place: d.place ?? null, responsible_id: d.responsibleId ?? null, purchased_on: d.purchasedOn ?? null, warranty_until: d.warrantyUntil ?? null, ...(d.isActive !== undefined ? { is_active: d.isActive } : {}) };
  return withTenant(ctx.tenantId, (tx) => (d.id ? updateRow<Equipment>(tx, ctx, catalogue, EQUIP, d.id, v) : insertRow<Equipment>(tx, ctx, catalogue, EQUIP, v))).catch(friendly);
}

export const deleteEquipment = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, EQUIP, id)).catch(friendly);

export async function listEquipment(ctx: Ctx, includeInactive = false): Promise<EquipmentRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EQUIP, "read");
    return (await tx.query(
      `SELECT e.id, e.name, e.serial, e.category, e.place, e.responsible_id, e.purchased_on::text, e.warranty_until::text, e.is_active, u.name AS responsible_name,
              (SELECT count(*)::int FROM mt_request r WHERE r.equipment_id = e.id AND r.closed_at IS NULL) AS open_requests,
              (e.warranty_until IS NOT NULL AND e.warranty_until >= current_date) AS under_warranty
         FROM mt_equipment e LEFT JOIN app_user u ON u.id = e.responsible_id WHERE ($1::boolean OR e.is_active) ORDER BY e.name`,
      [includeInactive],
    )).rows as EquipmentRow[];
  });
}

// ---------------------------------------------------------------- preventive plans

export async function listPlans(ctx: Ctx, equipmentId: string): Promise<Plan[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, EQUIP, equipmentId);
    return (await tx.query("SELECT id, equipment_id, title, every_days, next_due::text, is_active FROM mt_plan WHERE equipment_id = $1 ORDER BY next_due, title", [equipmentId])).rows as Plan[];
  });
}

const planInput = z.object({
  id: z.string().uuid().optional(),
  equipmentId: z.string().uuid(),
  title: z.string().trim().min(1, "Say what is to be done.").max(160),
  everyDays: z.coerce.number().int().min(1, "Every how many days? At least 1.").max(3650),
  nextDue: isoDate,
  isActive: z.boolean().optional(),
});

/** A preventive plan: every so many days a request is raised for the equipment, starting on the date given. Managers only. */
export async function savePlan(ctx: Ctx, raw: z.input<typeof planInput>): Promise<Plan> {
  const d = check(planInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await updateRow(tx, ctx, catalogue, EQUIP, d.equipmentId, {});
    const r = d.id
      ? await tx.query("UPDATE mt_plan SET title = $2, every_days = $3, next_due = $4, is_active = COALESCE($5, is_active) WHERE id = $1 AND equipment_id = $6 RETURNING id, equipment_id, title, every_days, next_due::text, is_active", [d.id, d.title, d.everyDays, d.nextDue, d.isActive ?? null, d.equipmentId])
      : await tx.query("INSERT INTO mt_plan (tenant_id, equipment_id, title, every_days, next_due, is_active) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, equipment_id, title, every_days, next_due::text, is_active", [ctx.tenantId, d.equipmentId, d.title, d.everyDays, d.nextDue, d.isActive ?? true]);
    if (!r.rows[0]) throw new UserError("That plan doesn't exist.");
    return r.rows[0] as Plan;
  });
}

export async function deletePlan(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const p = (await tx.query("SELECT equipment_id FROM mt_plan WHERE id = $1", [id])).rows[0];
    if (!p) throw new UserError("That plan doesn't exist.");
    await updateRow(tx, ctx, catalogue, EQUIP, p.equipment_id, {});
    await tx.query("DELETE FROM mt_plan WHERE id = $1", [id]);
  });
}

/**
 * Raise a request for every active plan whose date has come, once each: the plan's next date moves on by its interval until it is in the future,
 * and a plan whose last request is still open does not raise another. Run by a scheduled job; returns how many requests were made.
 */
export async function runDuePlans(tenantId: string, today = new Date().toISOString().slice(0, 10)): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const plans = (await tx.query(
      `SELECT p.id, p.equipment_id, p.title, p.every_days, p.next_due::text, COALESCE(e.responsible_id, (SELECT id FROM app_user WHERE is_active ORDER BY created_at LIMIT 1)) AS who, e.responsible_id
         FROM mt_plan p JOIN mt_equipment e ON e.id = p.equipment_id WHERE p.is_active AND e.is_active AND p.next_due <= $1::date ORDER BY p.next_due FOR UPDATE OF p`,
      [today],
    )).rows as { id: string; equipment_id: string; title: string; every_days: number; next_due: string; who: string; responsible_id: string | null }[];
    let made = 0;
    for (const p of plans) {
      const open = await tx.query("SELECT 1 FROM mt_request WHERE plan_id = $1 AND closed_at IS NULL LIMIT 1", [p.id]);
      if (!open.rowCount && p.who) {
        await tx.query(
          "INSERT INTO mt_request (tenant_id, number, equipment_id, title, kind, priority, requested_by, assignee_id, scheduled_for, plan_id) VALUES ($1,$2,$3,$4,'preventive',1,$5,$6,$7,$8)",
          [tenantId, await nextNumber(tx, tenantId, "maintenance.request", "MR"), p.equipment_id, p.title, p.who, p.responsible_id, p.next_due, p.id],
        );
        made++;
      }
      await tx.query("UPDATE mt_plan SET next_due = next_due + ((greatest(ceil(($2::date - next_due + 1)::numeric / every_days), 1))::int * every_days) WHERE id = $1", [p.id, today]);
    }
    return made;
  });
}

// ---------------------------------------------------------------- requests

const reqInput = z.object({
  equipmentId: z.string().uuid("Choose the equipment."),
  title: z.string().trim().min(1, "Say what is wrong.").max(160),
  description: z.string().trim().max(4000).optional().transform((v) => v || null),
  priority: z.coerce.number().int().min(0).max(3).optional(),
  scheduledFor: z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional(),
  assigneeId: z.union([z.string().uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
});

export async function createRequest(ctx: Ctx, raw: z.input<typeof reqInput>): Promise<{ id: string; number: string }> {
  const d = check(reqInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const eq = (await tx.query("SELECT is_active FROM mt_equipment WHERE id = $1", [d.equipmentId])).rows[0];
    if (!eq) throw new UserError("That equipment doesn't exist.");
    if (!eq.is_active) throw new UserError("That equipment is not in use any more.");
    return insertRow<{ id: string; number: string }>(tx, ctx, catalogue, REQ, {
      number: await nextNumber(tx, ctx.tenantId, "maintenance.request", "MR"), equipment_id: d.equipmentId, title: d.title, description: d.description ?? null, kind: "corrective", priority: d.priority ?? 1,
      requested_by: ctx.userId, assignee_id: d.assigneeId ?? null, scheduled_for: d.scheduledFor ?? null,
    });
  });
}

const ORDER = ["new", "in_progress", "repaired", "scrapped"] as const;

/** Move a request along: new, in progress, repaired or scrapped. Finishing it (repaired or scrapped) records the time; hours spent may be given then. */
export async function moveRequest(ctx: Ctx, id: string, stage: Stage, hours?: string): Promise<void> {
  if (!(ORDER as readonly string[]).includes(stage)) throw new UserError("Choose a stage.");
  const h = hours?.trim() ? check(z.string().regex(/^\d{1,5}(\.\d{1,2})?$/, "Enter the hours as a number."), hours.trim(), UserError) : null;
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, REQ, "write", id);
    const cur = await getRow<{ stage: Stage; assignee_id: string | null }>(tx, ctx, catalogue, REQ, id);
    const done = stage === "repaired" || stage === "scrapped";
    const vals: Record<string, unknown> = { stage, closed_at: done ? new Date().toISOString() : null };
    if (h !== null) vals.hours = h;
    if (stage === "in_progress" && !cur.assignee_id) vals.assignee_id = ctx.userId;
    await updateRow(tx, ctx, catalogue, REQ, id, vals);
    // Scrapping retires the equipment so nothing new is raised against it.
    if (stage === "scrapped") {
      await tx.query("UPDATE mt_equipment SET is_active = false WHERE id = (SELECT equipment_id FROM mt_request WHERE id = $1)", [id]);
    }
  });
}

export interface RequestFilter { stage?: Stage; open?: boolean; equipmentId?: string; mine?: boolean; q?: string }

export async function listRequests(ctx: Ctx, f: RequestFilter = {}): Promise<Request[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, REQ, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, REQ, "read");
    const params: unknown[] = [...scope.params];
    const w: string[] = ["TRUE"];
    if (f.stage) w.push(`r.stage = $${params.push(f.stage)}`);
    if (f.open) w.push("r.closed_at IS NULL");
    if (f.equipmentId) w.push(`r.equipment_id = $${params.push(f.equipmentId)}`);
    if (f.mine) w.push(`(r.assignee_id = $${params.push(ctx.userId)} OR r.requested_by = $${params.length})`);
    if (f.q?.trim()) {
      const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(r.number ILIKE ${p} OR r.title ILIKE ${p} OR e.name ILIKE ${p})`);
    }
    return (await tx.query(
      `SELECT r.id, r.number, r.equipment_id, e.name AS equipment_name, r.title, r.description, r.kind, r.priority, r.stage, r.requested_by, q.name AS requester_name, r.assignee_id, a.name AS assignee_name,
              r.scheduled_for::text, r.hours::text, r.created_at::text, r.closed_at::text, (r.closed_at IS NULL AND r.scheduled_for IS NOT NULL AND r.scheduled_for < current_date) AS overdue
         FROM (SELECT * FROM mt_request WHERE ${scope.sql}) r JOIN mt_equipment e ON e.id = r.equipment_id JOIN app_user q ON q.id = r.requested_by LEFT JOIN app_user a ON a.id = r.assignee_id
        WHERE ${w.join(" AND ")} ORDER BY (r.closed_at IS NOT NULL), r.priority DESC, r.created_at DESC LIMIT 500`,
      params,
    )).rows as Request[];
  });
}

export interface MaintenanceStats { open: number; overdue: number; urgent: number; doneThisMonth: number; avgHours: string | null }

export async function maintenanceStats(ctx: Ctx): Promise<MaintenanceStats> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, REQ, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, REQ, "read");
    const r = (await tx.query(
      `SELECT count(*) FILTER (WHERE closed_at IS NULL)::int AS open,
              count(*) FILTER (WHERE closed_at IS NULL AND scheduled_for < current_date)::int AS overdue,
              count(*) FILTER (WHERE closed_at IS NULL AND priority >= 3)::int AS urgent,
              count(*) FILTER (WHERE stage = 'repaired' AND closed_at >= date_trunc('month', now()))::int AS "doneThisMonth",
              round(avg(hours) FILTER (WHERE hours IS NOT NULL AND closed_at IS NOT NULL), 2)::text AS "avgHours"
         FROM mt_request WHERE ${scope.sql}`,
      scope.params,
    )).rows[0];
    return r as MaintenanceStats;
  });
}
