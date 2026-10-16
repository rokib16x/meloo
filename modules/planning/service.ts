import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check, isoDate, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import type { Tx } from "@/platform/db/pool";
import { catalogue } from "../index";
import { myEmployee } from "../hr/service";

const SLOT = "planning.slot";
const ROLE = "planning.role";

export interface Role { id: string; name: string; is_active: boolean }
export interface Slot { id: string; employee_id: string | null; user_id: string | null; role_id: string | null; starts_at: string; ends_at: string; note: string | null; status: "draft" | "published"; created_at: string; updated_at: string }
export interface SlotRow extends Slot { employee_name: string | null; role_name: string | null; hours: string; conflict: string | null }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That name is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by shifts.");
  if (pgCode(err) === "23514") throw new UserError("A shift must end after it starts and last at most 24 hours.");
  throw err;
};

// ---------------------------------------------------------------- roles

export const listRoles = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ROLE, "read");
    return (await tx.query("SELECT id, name, is_active FROM plan_role WHERE ($1::boolean OR is_active) ORDER BY name", [includeInactive])).rows as Role[];
  });
export async function saveRole(ctx: Ctx, input: { id?: string; name: string; isActive?: boolean }): Promise<Role> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(60), isActive: z.boolean().optional() }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => (d.id ? updateRow<Role>(tx, ctx, catalogue, ROLE, d.id, { name: d.name, ...(d.isActive !== undefined ? { is_active: d.isActive } : {}) }) : insertRow<Role>(tx, ctx, catalogue, ROLE, { name: d.name }))).catch(friendly);
}
export const deleteRole = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, ROLE, id)).catch(friendly);

// ---------------------------------------------------------------- shifts

const stamp = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a date and time.");
const slotInput = z.object({
  employeeId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  roleId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  startsAt: stamp, endsAt: stamp,
  note: z.string().trim().max(300).optional().transform((v) => (v === undefined ? undefined : v || null)),
});
export type SlotInput = z.input<typeof slotInput>;

/** What would make this shift impossible for the person: another shift at the same time, or approved time off. Returns a message, or null when it is fine. */
export async function conflictTx(tx: Tx, employeeId: string, startsAt: string, endsAt: string, exceptId?: string): Promise<string | null> {
  const other = await tx.query(
    "SELECT starts_at::text FROM plan_slot WHERE employee_id = $1 AND ($4::uuid IS NULL OR id <> $4) AND tstzrange(starts_at, ends_at) && tstzrange($2::timestamptz, $3::timestamptz) LIMIT 1",
    [employeeId, startsAt, endsAt, exceptId ?? null],
  );
  if (other.rowCount) return "That person already has a shift at that time.";
  const off = await tx.query(
    "SELECT 1 FROM hr_leave WHERE employee_id = $1 AND state = 'approved' AND daterange(date_from, date_to, '[]') && daterange(($2::timestamptz AT TIME ZONE 'UTC')::date, (($3::timestamptz - interval '1 second') AT TIME ZONE 'UTC')::date, '[]') LIMIT 1",
    [employeeId, startsAt, endsAt],
  );
  if (off.rowCount) return "That person is on approved time off then.";
  return null;
}

async function ownerUser(tx: Tx, employeeId: string | null): Promise<string | null> {
  if (!employeeId) return null;
  const r = await tx.query("SELECT user_id, state FROM hr_employee WHERE id = $1", [employeeId]);
  if (!r.rows[0]) throw new UserError("That employee doesn't exist.");
  if (r.rows[0].state !== "active") throw new UserError("That employee has left.");
  return (r.rows[0].user_id as string | null) ?? null;
}

export async function createSlot(ctx: Ctx, raw: SlotInput): Promise<Slot> {
  const d = check(slotInput, raw, UserError);
  if (Date.parse(d.endsAt) <= Date.parse(d.startsAt)) throw new UserError("A shift must end after it starts.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SLOT, "create");
    const user = await ownerUser(tx, d.employeeId ?? null);
    if (d.employeeId) {
      const c = await conflictTx(tx, d.employeeId, d.startsAt, d.endsAt);
      if (c) throw new UserError(c);
    }
    return insertRow<Slot>(tx, ctx, catalogue, SLOT, { employee_id: d.employeeId ?? null, user_id: user, role_id: d.roleId ?? null, starts_at: d.startsAt, ends_at: d.endsAt, note: d.note, created_by: ctx.userId });
  }).catch(friendly);
}

export async function updateSlot(ctx: Ctx, id: string, raw: Partial<SlotInput>): Promise<Slot> {
  const d = check(slotInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Slot>(tx, ctx, catalogue, SLOT, id);
    const employeeId = d.employeeId === undefined ? cur.employee_id : d.employeeId;
    const startsAt = d.startsAt ?? new Date(cur.starts_at).toISOString();
    const endsAt = d.endsAt ?? new Date(cur.ends_at).toISOString();
    if (Date.parse(endsAt) <= Date.parse(startsAt)) throw new UserError("A shift must end after it starts.");
    const user = await ownerUser(tx, employeeId);
    if (employeeId) {
      const c = await conflictTx(tx, employeeId, startsAt, endsAt, id);
      if (c) throw new UserError(c);
    }
    // Changing a published shift sends it back to draft: staff are not shown a change nobody has approved.
    return updateRow<Slot>(tx, ctx, catalogue, SLOT, id, { employee_id: employeeId, user_id: user, ...(d.roleId !== undefined ? { role_id: d.roleId } : {}), starts_at: startsAt, ends_at: endsAt, ...(d.note !== undefined ? { note: d.note } : {}), status: "draft" });
  }).catch(friendly);
}

export async function deleteSlot(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, SLOT, id));
}

/** Show every draft shift in the period to staff. Returns how many were published. */
export async function publishSlots(ctx: Ctx, from: string, to: string): Promise<number> {
  const a = check(isoDate, from, UserError);
  const b = check(isoDate, to, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, SLOT, "publish", null);
    const r = await tx.query("UPDATE plan_slot SET status = 'published', updated_at = now() WHERE status = 'draft' AND starts_at >= $1::date AND starts_at < ($2::date + 1) RETURNING id", [a, b]);
    return r.rowCount ?? 0;
  });
}

/** Copy one week of shifts to another week as drafts, skipping any that would clash for the person. Returns how many were made and how many skipped. */
export async function copyWeek(ctx: Ctx, fromMonday: string, toMonday: string): Promise<{ made: number; skipped: number }> {
  const a = check(isoDate, fromMonday, UserError);
  const b = check(isoDate, toMonday, UserError);
  if (a === b) throw new UserError("Choose a different week to copy to.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SLOT, "create");
    const shift = (await tx.query("SELECT ($2::date - $1::date) AS days", [a, b])).rows[0].days as number;
    const src = (await tx.query("SELECT employee_id, user_id, role_id, starts_at::text, ends_at::text, note FROM plan_slot WHERE starts_at >= $1::date AND starts_at < ($1::date + 7)", [a])).rows;
    let made = 0;
    let skipped = 0;
    for (const s of src) {
      const t = (await tx.query("SELECT ($1::timestamptz + make_interval(days => $3))::text AS s, ($2::timestamptz + make_interval(days => $3))::text AS e", [s.starts_at, s.ends_at, shift])).rows[0];
      if (s.employee_id && (await conflictTx(tx, s.employee_id, t.s, t.e))) { skipped++; continue; }
      await insertRow(tx, ctx, catalogue, SLOT, { employee_id: s.employee_id, user_id: s.user_id, role_id: s.role_id, starts_at: t.s, ends_at: t.e, note: s.note, created_by: ctx.userId });
      made++;
    }
    return { made, skipped };
  });
}

/** An employee takes a published open shift for themselves, if it does not clash with their other shifts or time off. */
export async function claimOpenShift(ctx: Ctx, id: string): Promise<Slot> {
  const me = await myEmployee(ctx);
  if (!me) throw new UserError("You don't have an employee record yet. Ask HR to add you.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SLOT, "read");
    const s = await getRow<Slot>(tx, ctx, catalogue, SLOT, id);
    if (s.employee_id) throw new UserError("That shift already has someone on it.");
    if (s.status !== "published") throw new UserError("That shift isn't open yet.");
    const c = await conflictTx(tx, me.id, new Date(s.starts_at).toISOString(), new Date(s.ends_at).toISOString());
    if (c) throw new UserError(c.replace("That person already has", "You already have").replace("That person is", "You are"));
    // The claim writes straight to the table: staff can read shifts but only planners may change them, and taking an open shift is the one change staff may make.
    const r = await tx.query("UPDATE plan_slot SET employee_id = $2, user_id = $3, updated_at = now() WHERE id = $1 AND employee_id IS NULL RETURNING id", [id, me.id, ctx.userId]);
    if (r.rowCount !== 1) throw new UserError("Someone else just took that shift.");
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'planning.claimed',$3,$4,'{}')", [ctx.tenantId, ctx.userId, SLOT, id]);
    return getRow<Slot>(tx, ctx, catalogue, SLOT, id);
  }).catch(friendly);
}

export interface SlotFilter { from?: string; to?: string; employeeId?: string; mine?: boolean; openOnly?: boolean; page?: number; pageSize?: number }

export async function listSlots(ctx: Ctx, f: SlotFilter = {}): Promise<SlotRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SLOT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, SLOT, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.from) w.push(`s.starts_at >= $${params.push(f.from)}::date`);
    if (f.to) w.push(`s.starts_at < ($${params.push(f.to)}::date + 1)`);
    if (f.employeeId) w.push(`s.employee_id = $${params.push(f.employeeId)}`);
    if (f.mine) w.push(`s.user_id = $${params.push(ctx.userId)}`);
    if (f.openOnly) w.push("s.employee_id IS NULL");
    const size = Math.min(f.pageSize ?? 200, 500);
    return (await tx.query(
      `SELECT s.id, s.employee_id, s.user_id, s.role_id, s.starts_at::text, s.ends_at::text, s.note, s.status, s.created_at::text, s.updated_at::text,
              e.name AS employee_name, r.name AS role_name, round(extract(epoch FROM (s.ends_at - s.starts_at)) / 3600.0, 2)::text AS hours,
              (SELECT CASE WHEN EXISTS (SELECT 1 FROM hr_leave l WHERE l.employee_id = s.employee_id AND l.state = 'approved' AND daterange(l.date_from, l.date_to, '[]') && daterange((s.starts_at AT TIME ZONE 'UTC')::date, ((s.ends_at - interval '1 second') AT TIME ZONE 'UTC')::date, '[]')) THEN 'On approved time off' END) AS conflict
         FROM (SELECT * FROM plan_slot WHERE ${scope.sql}) s LEFT JOIN hr_employee e ON e.id = s.employee_id LEFT JOIN plan_role r ON r.id = s.role_id
        WHERE ${w.join(" AND ")} ORDER BY s.starts_at, e.name NULLS FIRST LIMIT ${size}`,
      params,
    )).rows as SlotRow[];
  });
}

/** Planned hours per person in a period (published and draft), for the planner's overview. */
export async function plannedHours(ctx: Ctx, from: string, to: string): Promise<{ employee_id: string; employee_name: string; shifts: number; hours: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SLOT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, SLOT, "read");
    const params = [...scope.params, from, to];
    return (await tx.query(
      `SELECT e.id AS employee_id, e.name AS employee_name, count(*)::int AS shifts, round(sum(extract(epoch FROM (s.ends_at - s.starts_at)) / 3600.0), 2)::text AS hours
         FROM (SELECT * FROM plan_slot WHERE ${scope.sql}) s JOIN hr_employee e ON e.id = s.employee_id
        WHERE s.starts_at >= $${params.length - 1}::date AND s.starts_at < ($${params.length}::date + 1) GROUP BY e.id, e.name ORDER BY e.name`,
      params,
    )).rows;
  });
}

// ---------------------------------------------------------------- templates

const TEMPLATE = "planning.template";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export interface Template { id: string; name: string; role_id: string | null; role_name: string | null; start_time: string; end_time: string; note: string | null; is_active: boolean }

export async function listTemplates(ctx: Ctx, includeInactive = false): Promise<Template[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TEMPLATE, "read");
    return (await tx.query(
      "SELECT t.id, t.name, t.role_id, r.name AS role_name, to_char(t.start_time, 'HH24:MI') AS start_time, to_char(t.end_time, 'HH24:MI') AS end_time, t.note, t.is_active FROM plan_template t LEFT JOIN plan_role r ON r.id = t.role_id WHERE ($1::boolean OR t.is_active) ORDER BY t.start_time, t.name",
      [includeInactive],
    )).rows as Template[];
  });
}

export async function saveTemplate(ctx: Ctx, input: { id?: string; name: string; roleId?: string; startTime: string; endTime: string; note?: string; isActive?: boolean }): Promise<void> {
  const d = check(z.object({
    id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
    name: z.string().trim().min(1, "Give the template a name.").max(60),
    roleId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
    startTime: z.string().regex(TIME, "Enter times like 08:00."),
    endTime: z.string().regex(TIME, "Enter times like 16:00."),
    note: z.string().trim().max(300).optional().transform((v) => v || null),
    isActive: z.boolean().optional(),
  }), input, UserError);
  if (d.startTime === d.endTime) throw new UserError("A shift can't start and end at the same time.");
  await withTenant(ctx.tenantId, async (tx) => {
    const vals: Record<string, unknown> = { name: d.name, role_id: d.roleId ?? null, start_time: d.startTime, end_time: d.endTime, note: d.note };
    if (d.isActive !== undefined) vals.is_active = d.isActive;
    if (d.id) await updateRow(tx, ctx, catalogue, TEMPLATE, d.id, vals);
    else await insertRow(tx, ctx, catalogue, TEMPLATE, vals);
  }).catch(friendly);
}

export async function deleteTemplate(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, TEMPLATE, id));
}

/**
 * Lay a template over a range of days for one person (or as open shifts) as drafts, on the chosen weekdays (0 is Sunday). A day where the person
 * already has a shift, or is on approved time off, is skipped, as when copying a week. Returns how many were made and how many skipped.
 */
export async function applyTemplate(ctx: Ctx, input: { templateId: string; employeeId?: string; from: string; to: string; weekdays: number[] }): Promise<{ made: number; skipped: number }> {
  const d = check(z.object({
    templateId: z.string().uuid("Choose a template."),
    employeeId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
    from: isoDate, to: isoDate,
    weekdays: z.array(z.number().int().min(0).max(6)).min(1, "Choose at least one day of the week.").max(7),
  }), input, UserError);
  if (d.to < d.from) throw new UserError("The last day can't be before the first.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SLOT, "create");
    const t = (await tx.query("SELECT role_id, start_time::text AS s, end_time::text AS e, note, is_active FROM plan_template WHERE id = $1", [d.templateId])).rows[0];
    if (!t || !t.is_active) throw new UserError("That template isn't available.");
    const days = (await tx.query("SELECT day::date::text AS d FROM generate_series($1::date, $2::date, interval '1 day') AS g(day) WHERE extract(dow FROM day)::int = ANY($3::int[]) ORDER BY day", [d.from, d.to, d.weekdays])).rows.map((r) => r.d as string);
    if (days.length > 93) throw new UserError("Apply a template to at most about three months at a time.");
    const user = await ownerUser(tx, d.employeeId ?? null);
    let made = 0;
    let skipped = 0;
    for (const day of days) {
      const w = (await tx.query(
        "SELECT (($1::date + $2::time) AT TIME ZONE 'UTC')::text AS st, ((CASE WHEN $3::time > $2::time THEN $1::date + $3::time ELSE $1::date + 1 + $3::time END) AT TIME ZONE 'UTC')::text AS en",
        [day, t.s, t.e],
      )).rows[0] as { st: string; en: string };
      const startsAt = w.st;
      const endsAt = w.en;
      if (d.employeeId && (await conflictTx(tx, d.employeeId, startsAt, endsAt))) { skipped++; continue; }
      await insertRow(tx, ctx, catalogue, SLOT, { employee_id: d.employeeId ?? null, user_id: user, role_id: t.role_id, starts_at: startsAt, ends_at: endsAt, note: t.note, created_by: ctx.userId });
      made++;
    }
    return { made, skipped };
  }).catch(friendly);
}
