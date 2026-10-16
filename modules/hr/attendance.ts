import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { myEmployee } from "./service";

const ATT = "hr.attendance";

export interface Attendance { id: string; employee_id: string; user_id: string | null; check_in: string; check_out: string | null; source: "self" | "manual"; note: string | null; created_at: string; updated_at: string }
export interface AttendanceRow extends Attendance { employee_name: string; hours: string; open: boolean }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That person is already checked in. Check out first.");
  throw err;
};

/** Start of the working stretch for the signed-in person. */
export async function checkIn(ctx: Ctx): Promise<Attendance> {
  const me = await myEmployee(ctx);
  if (!me) throw new UserError("You don't have an employee record yet. Ask HR to add you.");
  if (me.state !== "active") throw new UserError("Your employee record is not active.");
  return withTenant(ctx.tenantId, (tx) => insertRow<Attendance>(tx, ctx, catalogue, ATT, { employee_id: me.id, user_id: ctx.userId, check_in: new Date().toISOString(), source: "self", created_by: ctx.userId })).catch(friendly);
}

export async function checkOut(ctx: Ctx): Promise<Attendance> {
  const me = await myEmployee(ctx);
  if (!me) throw new UserError("You don't have an employee record yet. Ask HR to add you.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ATT, "write");
    const open = (await tx.query("SELECT id FROM hr_attendance WHERE employee_id = $1 AND check_out IS NULL AND user_id = $2", [me.id, ctx.userId])).rows[0];
    if (!open) throw new UserError("You are not checked in.");
    return updateRow<Attendance>(tx, ctx, catalogue, ATT, open.id as string, { check_out: new Date().toISOString() });
  });
}

const stamp = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a date and time.");
const manualInput = z.object({ employeeId: uuid("Choose the employee."), checkIn: stamp, checkOut: stamp.optional().nullable(), note: z.string().trim().max(300).optional() });
export type ManualAttendance = z.input<typeof manualInput>;

async function assertNoOverlap(tx: import("@/platform/db/pool").Tx, employeeId: string, from: string, to: string | null, exceptId?: string): Promise<void> {
  const r = await tx.query(
    "SELECT 1 FROM hr_attendance WHERE employee_id = $1 AND ($4::uuid IS NULL OR id <> $4) AND tstzrange(check_in, COALESCE(check_out, 'infinity'), '[)') && tstzrange($2::timestamptz, COALESCE($3::timestamptz, 'infinity'), '[)') LIMIT 1",
    [employeeId, from, to, exceptId ?? null],
  );
  if (r.rowCount) throw new UserError("That overlaps another attendance record of the same person.");
}

/** HR adds a missing record (forgot to check in or out). Never overlaps another stretch of the same person. */
export async function addAttendance(ctx: Ctx, raw: ManualAttendance): Promise<Attendance> {
  const d = check(manualInput, raw, UserError);
  if (d.checkOut && Date.parse(d.checkOut) <= Date.parse(d.checkIn)) throw new UserError("Checking out must be after checking in.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ATT, "adjust", null);
    const emp = (await tx.query("SELECT user_id FROM hr_employee WHERE id = $1", [d.employeeId])).rows[0];
    if (!emp) throw new UserError("That employee doesn't exist.");
    await assertNoOverlap(tx, d.employeeId, d.checkIn, d.checkOut ?? null);
    return insertRow<Attendance>(tx, ctx, catalogue, ATT, { employee_id: d.employeeId, user_id: emp.user_id, check_in: d.checkIn, check_out: d.checkOut ?? null, source: "manual", note: d.note || null, created_by: ctx.userId });
  }).catch(friendly);
}

export async function updateAttendance(ctx: Ctx, id: string, raw: { checkIn?: string; checkOut?: string | null; note?: string }): Promise<Attendance> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ATT, "adjust", null);
    const cur = await getRow<Attendance>(tx, ctx, catalogue, ATT, id);
    const from = raw.checkIn ?? cur.check_in;
    const to = raw.checkOut === undefined ? cur.check_out : raw.checkOut;
    if (Number.isNaN(Date.parse(from)) || (to && Number.isNaN(Date.parse(to)))) throw new UserError("Enter a date and time.");
    if (to && Date.parse(to) <= Date.parse(from)) throw new UserError("Checking out must be after checking in.");
    await assertNoOverlap(tx, cur.employee_id, from, to, id);
    return updateRow<Attendance>(tx, ctx, catalogue, ATT, id, { check_in: from, check_out: to, note: raw.note === undefined ? cur.note : raw.note.trim() || null, source: "manual" });
  }).catch(friendly);
}

export async function deleteAttendance(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ATT, "adjust", null);
    await deleteRow(tx, ctx, catalogue, ATT, id);
  });
}

export interface AttendanceFilter { id?: string; employeeId?: string; mine?: boolean; from?: string; to?: string; openOnly?: boolean; page?: number; pageSize?: number }

export async function listAttendance(ctx: Ctx, f: AttendanceFilter = {}): Promise<{ rows: AttendanceRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ATT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ATT, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`a.id = $${params.push(f.id)}`);
    if (f.employeeId) w.push(`a.employee_id = $${params.push(f.employeeId)}`);
    if (f.mine) w.push(`a.user_id = $${params.push(ctx.userId)}`);
    if (f.from) w.push(`a.check_in >= $${params.push(f.from)}::date`);
    if (f.to) w.push(`a.check_in < ($${params.push(f.to)}::date + 1)`);
    if (f.openOnly) w.push("a.check_out IS NULL");
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM hr_attendance WHERE ${scope.sql}) a JOIN hr_employee e ON e.id = a.employee_id`;
    const rows = await tx.query(
      `SELECT a.id, a.employee_id, a.user_id, a.check_in::text, a.check_out::text, a.source, a.note, a.created_at::text, a.updated_at::text, e.name AS employee_name,
              round(extract(epoch FROM (COALESCE(a.check_out, now()) - a.check_in)) / 3600.0, 2)::text AS hours, (a.check_out IS NULL) AS open
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY a.check_in DESC LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as AttendanceRow[], total: total.rows[0].n };
  });
}

export interface AttendanceSummary { employee_id: string; employee_name: string; days: number; hours: string; overtime: string }

/**
 * Per person over a period: days at work, hours, and overtime. Hours are added per calendar day (UTC) and whatever is over the company's
 * hours per day counts as overtime. Someone still checked in counts up to now.
 */
export async function attendanceSummary(ctx: Ctx, f: { from: string; to: string; employeeId?: string }): Promise<AttendanceSummary[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ATT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ATT, "read");
    const params: unknown[] = [...scope.params];
    const from = `$${params.push(f.from)}::date`;
    const to = `$${params.push(f.to)}::date`;
    const emp = f.employeeId ? `AND a.employee_id = $${params.push(f.employeeId)}` : "";
    const r = await tx.query(
      `WITH day AS (
         SELECT a.employee_id, (a.check_in AT TIME ZONE 'UTC')::date AS d, sum(extract(epoch FROM (COALESCE(a.check_out, now()) - a.check_in)) / 3600.0) AS h
           FROM (SELECT * FROM hr_attendance WHERE ${scope.sql}) a WHERE a.check_in >= ${from} AND a.check_in < ${to} + 1 ${emp} GROUP BY 1, 2
       ), std AS (SELECT COALESCE((SELECT work_hours FROM hr_setting LIMIT 1), 8) AS h)
       SELECT e.id AS employee_id, e.name AS employee_name, count(*)::int AS days, round(sum(day.h), 2)::text AS hours, round(sum(GREATEST(day.h - std.h, 0)), 2)::text AS overtime
         FROM day JOIN hr_employee e ON e.id = day.employee_id CROSS JOIN std GROUP BY e.id, e.name ORDER BY e.name`,
      params,
    );
    return r.rows as AttendanceSummary[];
  });
}

export async function whoIsIn(ctx: Ctx): Promise<{ employee_id: string; employee_name: string; since: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ATT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ATT, "read");
    return (await tx.query(`SELECT a.employee_id, e.name AS employee_name, a.check_in::text AS since FROM (SELECT * FROM hr_attendance WHERE ${scope.sql}) a JOIN hr_employee e ON e.id = a.employee_id WHERE a.check_out IS NULL ORDER BY e.name`, scope.params)).rows;
  });
}

export async function setWorkHours(ctx: Ctx, hours: number): Promise<void> {
  if (!(hours > 0 && hours <= 24)) throw new UserError("Hours per day must be between 0 and 24.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ATT, "adjust", null);
    await tx.query("UPDATE hr_setting SET work_hours = $1", [hours]);
  });
}
