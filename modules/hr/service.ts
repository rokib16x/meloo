import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, assertRowAccess, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const EMP = "hr.employee";
const PRIV = "hr.private";
const DEPT = "hr.department";
const JOB = "hr.job";
const LTYPE = "hr.leave_type";
const ALLOC = "hr.allocation";
const HOLIDAY = "hr.holiday";
const LEAVE = "hr.leave";

export interface Department { id: string; name: string }
export interface Job { id: string; name: string; department_id: string | null; description: string | null }
export interface Employee {
  id: string; number: string; name: string; user_id: string | null; job_id: string | null; department_id: string | null; manager_id: string | null;
  work_email: string | null; work_phone: string | null; hire_date: string | null; state: "active" | "left"; left_on: string | null; created_by: string; created_at: string; updated_at: string;
}
export interface EmployeeRow extends Employee { job_name: string | null; department_name: string | null; manager_name: string | null; reports: number }
export interface LeaveType { id: string; name: string; paid: boolean; needs_approval: boolean; needs_allocation: boolean; is_active: boolean }
export interface Allocation { id: string; employee_id: string; user_id: string | null; type_id: string; days: string; valid_from: string; valid_to: string | null; note: string | null; created_at: string }
export interface Holiday { id: string; day: string; name: string }
export interface Leave {
  id: string; number: string; employee_id: string; user_id: string | null; approver_id: string | null; type_id: string; date_from: string; date_to: string; half_day: boolean; days: string; reason: string | null;
  state: "requested" | "approved" | "refused" | "cancelled"; decided_by: string | null; decided_at: string | null; decision_note: string | null; created_by: string; created_at: string; updated_at: string;
}
export interface LeaveRow extends Leave { employee_name: string; type_name: string; approver_name: string | null; department_name: string | null }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That name or value is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by other records. Remove or change them first.");
  throw err;
};
const text = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional();
const optId = z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional();
const optDate = z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional();

// ---------------------------------------------------------------- departments, jobs

export const listDepartments = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, DEPT, "read");
    return (await tx.query("SELECT id, name FROM hr_department ORDER BY name")).rows as Department[];
  });
export async function saveDepartment(ctx: Ctx, input: { id?: string; name: string }): Promise<Department> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a department name.").max(80) }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => (d.id ? updateRow<Department>(tx, ctx, catalogue, DEPT, d.id, { name: d.name }) : insertRow<Department>(tx, ctx, catalogue, DEPT, { name: d.name }))).catch(friendly);
}
export const deleteDepartment = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, DEPT, id)).catch(friendly);

export const listJobs = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, JOB, "read");
    return (await tx.query("SELECT id, name, department_id, description FROM hr_job ORDER BY name")).rows as Job[];
  });
export async function saveJob(ctx: Ctx, input: { id?: string; name: string; departmentId?: string | null; description?: string }): Promise<Job> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a job title.").max(80), departmentId: optId, description: text(1000) }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.departmentId !== undefined) vals.department_id = d.departmentId;
    if (d.description !== undefined) vals.description = d.description;
    return d.id ? updateRow<Job>(tx, ctx, catalogue, JOB, d.id, vals) : insertRow<Job>(tx, ctx, catalogue, JOB, vals);
  }).catch(friendly);
}
export const deleteJob = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, JOB, id)).catch(friendly);

// ---------------------------------------------------------------- employees

const employeeInput = z.object({
  name: z.string().trim().min(1, "Enter the person's name.").max(160),
  userId: optId,
  jobId: optId,
  departmentId: optId,
  managerId: optId,
  workEmail: z.union([z.literal(""), z.string().trim().email("Enter a valid work email."), z.null()]).transform((v) => v || null).optional(),
  workPhone: text(40),
  hireDate: optDate,
});
export type EmployeeInput = z.input<typeof employeeInput>;

function employeeColumns(d: Partial<z.output<typeof employeeInput>>): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("name", d.name); set("user_id", d.userId); set("job_id", d.jobId); set("department_id", d.departmentId); set("manager_id", d.managerId); set("work_email", d.workEmail); set("work_phone", d.workPhone); set("hire_date", d.hireDate);
  return c;
}

/** Inside the caller's transaction, so a hire elsewhere (recruitment) and the new employee record commit together. */
export async function createEmployeeTx(tx: Tx, ctx: Ctx, raw: EmployeeInput): Promise<Employee> {
  const d = check(employeeInput, raw, UserError);
  const emp = await insertRow<Employee>(tx, ctx, catalogue, EMP, { ...employeeColumns(d), number: await nextNumber(tx, ctx.tenantId, "hr.employee", "E"), created_by: ctx.userId });
  await tx.query("INSERT INTO hr_employee_private (tenant_id, employee_id, user_id) VALUES ($1,$2,$3)", [ctx.tenantId, emp.id, emp.user_id]);
  return emp;
}

export async function createEmployee(ctx: Ctx, raw: EmployeeInput): Promise<Employee> {
  return withTenant(ctx.tenantId, (tx) => createEmployeeTx(tx, ctx, raw)).catch((e) => {
    if (uniqueViolation(e)?.includes("user_id")) throw new UserError("That sign-in account already belongs to another employee.");
    return friendly(e);
  });
}

export async function updateEmployee(ctx: Ctx, id: string, raw: Partial<EmployeeInput>): Promise<Employee> {
  const d = check(employeeInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Employee>(tx, ctx, catalogue, EMP, id);
    if (d.managerId && d.managerId === id) throw new UserError("A person can't be their own manager.");
    if (d.managerId) {
      // No loops: the manager must not report, directly or not, to this person.
      const loop = await tx.query("WITH RECURSIVE up(id) AS (SELECT $1::uuid UNION SELECT e.manager_id FROM hr_employee e JOIN up ON e.id = up.id WHERE e.manager_id IS NOT NULL) SELECT 1 FROM up WHERE id = $2", [d.managerId, id]);
      if (loop.rowCount) throw new UserError("That would make a loop: the chosen manager already reports to this person.");
    }
    const vals = employeeColumns(d);
    const emp = Object.keys(vals).length ? await updateRow<Employee>(tx, ctx, catalogue, EMP, id, vals) : cur;
    if (d.userId !== undefined) await tx.query("UPDATE hr_employee_private SET user_id = $2 WHERE employee_id = $1", [id, d.userId]);
    return emp;
  }).catch((e) => {
    if (uniqueViolation(e)?.includes("user_id")) throw new UserError("That sign-in account already belongs to another employee.");
    return friendly(e);
  });
}

/** Someone leaves the company: they stay on record, and their open time off requests are cancelled. */
export async function setEmployeeState(ctx: Ctx, id: string, state: "active" | "left", on?: string): Promise<Employee> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Employee>(tx, ctx, catalogue, EMP, id);
    if (cur.state === state) throw new UserError(state === "left" ? "This person has already left." : "This person is already active.");
    const when = on ? check(isoDate, on, UserError) : new Date().toISOString().slice(0, 10);
    if (state === "left") await tx.query("UPDATE hr_leave SET state = 'cancelled', updated_at = now() WHERE employee_id = $1 AND state = 'requested'", [id]);
    return updateRow<Employee>(tx, ctx, catalogue, EMP, id, { state, left_on: state === "left" ? when : null });
  });
}

export async function deleteEmployee(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, EMP, "delete", id);
    if ((await tx.query("SELECT 1 FROM hr_leave WHERE employee_id = $1 UNION ALL SELECT 1 FROM hr_allocation WHERE employee_id = $1 UNION ALL SELECT 1 FROM hr_employee WHERE manager_id = $1 LIMIT 1", [id])).rowCount) {
      throw new UserError("This person has time off records or people reporting to them. Mark them as left instead of deleting.");
    }
    await tx.query("DELETE FROM hr_employee_private WHERE employee_id = $1", [id]);
    await deleteRow(tx, ctx, catalogue, EMP, id);
  }).catch(friendly);
}

export interface EmployeeFilter { id?: string; q?: string; state?: "active" | "left"; departmentId?: string; jobId?: string; managerId?: string; userId?: string; page?: number; pageSize?: number }

export async function listEmployees(ctx: Ctx, f: EmployeeFilter = {}): Promise<{ rows: EmployeeRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EMP, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, EMP, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`e.id = $${params.push(f.id)}`);
    if (f.state) w.push(`e.state = $${params.push(f.state)}`);
    if (f.departmentId) w.push(`e.department_id = $${params.push(f.departmentId)}`);
    if (f.jobId) w.push(`e.job_id = $${params.push(f.jobId)}`);
    if (f.managerId) w.push(`e.manager_id = $${params.push(f.managerId)}`);
    if (f.userId) w.push(`e.user_id = $${params.push(f.userId)}`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(e.name ILIKE ${q} OR e.number ILIKE ${q} OR e.work_email ILIKE ${q} OR j.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM hr_employee WHERE ${scope.sql}) e LEFT JOIN hr_job j ON j.id = e.job_id LEFT JOIN hr_department d ON d.id = e.department_id LEFT JOIN hr_employee m ON m.id = e.manager_id`;
    const rows = await tx.query(
      `SELECT e.id, e.number, e.name, e.user_id, e.job_id, e.department_id, e.manager_id, e.work_email, e.work_phone, e.hire_date::text, e.state, e.left_on::text, e.created_by, e.created_at::text, e.updated_at::text,
              j.name AS job_name, d.name AS department_name, m.name AS manager_name, (SELECT count(*)::int FROM hr_employee r WHERE r.manager_id = e.id AND r.state = 'active') AS reports
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY e.state, e.name, e.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as EmployeeRow[], total: total.rows[0].n };
  });
}

export async function getEmployee(ctx: Ctx, id: string): Promise<EmployeeRow> {
  const r = (await listEmployees(ctx, { id, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That person doesn't exist.");
  return r;
}

/** The employee record that belongs to the person signed in, if they have one. */
export async function myEmployee(ctx: Ctx): Promise<EmployeeRow | null> {
  return (await listEmployees(ctx, { userId: ctx.userId, pageSize: 1 })).rows[0] ?? null;
}

export interface PrivateInfo { id: string; employee_id: string; birthday: string | null; private_email: string | null; private_phone: string | null; address: string | null; national_id: string | null; bank_account: string | null; emergency_name: string | null; emergency_phone: string | null; notes: string | null }

/** Private details: only the person themselves and HR officers can read or change them. */
export async function getPrivate(ctx: Ctx, employeeId: string): Promise<PrivateInfo | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PRIV, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, PRIV, "read", 2);
    const r = await tx.query(`SELECT id, employee_id, birthday::text, private_email, private_phone, address, national_id, bank_account, emergency_name, emergency_phone, notes FROM (SELECT * FROM hr_employee_private WHERE ${scope.sql}) p WHERE employee_id = $1`, [employeeId, ...scope.params]);
    return (r.rows[0] as PrivateInfo | undefined) ?? null;
  });
}

const privateInput = z.object({
  birthday: optDate, privateEmail: text(200), privatePhone: text(40), address: text(500), nationalId: text(60), bankAccount: text(80), emergencyName: text(120), emergencyPhone: text(40), notes: text(2000),
});
export async function savePrivate(ctx: Ctx, employeeId: string, raw: z.input<typeof privateInput>): Promise<void> {
  const d = check(privateInput, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    const row = (await tx.query("SELECT id FROM hr_employee_private WHERE employee_id = $1", [employeeId])).rows[0];
    if (!row) throw new UserError("That person doesn't exist.");
    const vals: Record<string, unknown> = {};
    const set = (k: string, v: unknown) => { if (v !== undefined) vals[k] = v; };
    set("birthday", d.birthday); set("private_email", d.privateEmail); set("private_phone", d.privatePhone); set("address", d.address); set("national_id", d.nationalId); set("bank_account", d.bankAccount);
    set("emergency_name", d.emergencyName); set("emergency_phone", d.emergencyPhone); set("notes", d.notes);
    await updateRow(tx, ctx, catalogue, PRIV, row.id as string, vals);
  });
}

// ---------------------------------------------------------------- leave types, holidays, weekend

export const listLeaveTypes = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LTYPE, "read");
    return (await tx.query("SELECT id, name, paid, needs_approval, needs_allocation, is_active FROM hr_leave_type WHERE ($1::boolean OR is_active) ORDER BY name", [includeInactive])).rows as LeaveType[];
  });

export async function saveLeaveType(ctx: Ctx, input: { id?: string; name: string; paid?: boolean; needsApproval?: boolean; needsAllocation?: boolean; isActive?: boolean }): Promise<LeaveType> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(60), paid: z.boolean().optional(), needsApproval: z.boolean().optional(), needsAllocation: z.boolean().optional(), isActive: z.boolean().optional() }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.paid !== undefined) vals.paid = d.paid;
    if (d.needsApproval !== undefined) vals.needs_approval = d.needsApproval;
    if (d.needsAllocation !== undefined) vals.needs_allocation = d.needsAllocation;
    if (d.isActive !== undefined) vals.is_active = d.isActive;
    return d.id ? updateRow<LeaveType>(tx, ctx, catalogue, LTYPE, d.id, vals) : insertRow<LeaveType>(tx, ctx, catalogue, LTYPE, vals);
  }).catch(friendly);
}

export const listHolidays = (ctx: Ctx, year?: number) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, HOLIDAY, "read");
    return (await tx.query("SELECT id, day::text, name FROM hr_holiday WHERE ($1::int IS NULL OR extract(year FROM day) = $1) ORDER BY day", [year ?? null])).rows as Holiday[];
  });
export async function addHoliday(ctx: Ctx, input: { day: string; name: string }): Promise<Holiday> {
  const d = check(z.object({ day: isoDate, name: z.string().trim().min(1, "Enter a name.").max(80) }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => insertRow<Holiday>(tx, ctx, catalogue, HOLIDAY, d)).catch((e) => {
    if (uniqueViolation(e)) throw new UserError("That day is already a holiday.");
    throw e;
  });
}
export const deleteHoliday = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, HOLIDAY, id));

export async function getWeekend(ctx: Ctx): Promise<number[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, HOLIDAY, "read");
    return weekendTx(tx);
  });
}
async function weekendTx(tx: Tx): Promise<number[]> {
  return ((await tx.query("SELECT weekend FROM hr_setting LIMIT 1")).rows[0]?.weekend as number[] | undefined) ?? [5, 6];
}
/** Which days are not working days (0 Sunday to 6 Saturday). */
export async function setWeekend(ctx: Ctx, days: number[]): Promise<void> {
  const d = check(z.array(z.number().int().min(0).max(6)).max(6), days, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, HOLIDAY, "write");
    await tx.query("INSERT INTO hr_setting (tenant_id, weekend) VALUES ($1,$2) ON CONFLICT (tenant_id) DO UPDATE SET weekend = $2", [ctx.tenantId, [...new Set(d)].sort()]);
  });
}

/** Working days from one date to another, both included, leaving out weekends and company holidays. Worked out in the database. */
async function workingDaysTx(tx: Tx, from: string, to: string, half: boolean): Promise<string> {
  const r = await tx.query(
    `SELECT count(*)::int AS n FROM generate_series($1::date, $2::date, interval '1 day') g(d)
      WHERE NOT (extract(dow FROM g.d)::int = ANY($3::int[])) AND NOT EXISTS (SELECT 1 FROM hr_holiday h WHERE h.day = g.d::date)`,
    [from, to, await weekendTx(tx)],
  );
  const n = r.rows[0].n as number;
  if (n === 0) throw new UserError("Those dates are all weekends or holidays, so there is nothing to take off.");
  return half ? "0.5" : String(n);
}

// ---------------------------------------------------------------- allocations and balances

export async function createAllocation(ctx: Ctx, raw: { employeeId: string; typeId: string; days: string | number; validFrom: string; validTo?: string; note?: string }): Promise<Allocation> {
  const d = check(z.object({ employeeId: uuid("Choose the employee."), typeId: uuid("Choose the kind of leave."), days: decimal({ int: 4, frac: 2, min: "positive", message: "Enter the number of days (more than zero)." }), validFrom: isoDate, validTo: optDate, note: text(300) }), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const emp = await getRow<Employee>(tx, ctx, catalogue, EMP, d.employeeId);
    return insertRow<Allocation>(tx, ctx, catalogue, ALLOC, { employee_id: d.employeeId, user_id: emp.user_id, type_id: d.typeId, days: d.days, valid_from: d.validFrom, valid_to: d.validTo ?? null, note: d.note ?? null, created_by: ctx.userId });
  }).catch(friendly);
}

export async function deleteAllocation(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertRowAccess(tx, ctx, catalogue, ALLOC, "delete", id);
    const a = (await tx.query("SELECT employee_id, type_id FROM hr_allocation WHERE id = $1", [id])).rows[0];
    if (!a) throw new UserError("That allocation doesn't exist.");
    await deleteRow(tx, ctx, catalogue, ALLOC, id);
    const left = await balanceTx(tx, a.employee_id as string, a.type_id as string, new Date().toISOString().slice(0, 10));
    if (Number(left.remaining) < 0) throw new UserError("Removing this would leave the person with more leave taken than allocated.");
  });
}

export interface Balance { type_id: string; type_name: string; allocated: string; taken: string; pending: string; remaining: string; needs_allocation: boolean }

async function balanceTx(tx: Tx, employeeId: string, typeId: string, asOf: string) {
  const r = (
    await tx.query(
      `SELECT COALESCE((SELECT sum(days) FROM hr_allocation a WHERE a.employee_id = $1 AND a.type_id = $2 AND a.valid_from <= $3::date AND (a.valid_to IS NULL OR a.valid_to >= $3::date)), 0)::numeric(8,2) AS allocated,
              COALESCE((SELECT sum(days) FROM hr_leave l WHERE l.employee_id = $1 AND l.type_id = $2 AND l.state = 'approved'), 0)::numeric(8,2) AS taken,
              COALESCE((SELECT sum(days) FROM hr_leave l WHERE l.employee_id = $1 AND l.type_id = $2 AND l.state = 'requested'), 0)::numeric(8,2) AS pending`,
      [employeeId, typeId, asOf],
    )
  ).rows[0];
  const remaining = (await tx.query("SELECT ($1::numeric - $2::numeric - $3::numeric)::numeric(8,2)::text AS r", [r.allocated, r.taken, r.pending])).rows[0].r as string;
  return { allocated: String(r.allocated), taken: String(r.taken), pending: String(r.pending), remaining };
}

/** For each kind of leave: what was allocated and is valid today, taken (approved), waiting (requested) and what is left. */
export async function balances(ctx: Ctx, employeeId: string): Promise<Balance[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<Employee>(tx, ctx, catalogue, EMP, employeeId);
    // Allocation and leave rows are limited to what this person may see.
    await assertCan(tx, ctx, catalogue, ALLOC, "read");
    const aScope = await scopedWhere(tx, ctx, catalogue, ALLOC, "read", 3);
    const lScope = await scopedWhere(tx, ctx, catalogue, LEAVE, "read", 3 + aScope.params.length);
    const today = new Date().toISOString().slice(0, 10);
    const r = await tx.query(
      `SELECT t.id AS type_id, t.name AS type_name, t.needs_allocation,
              COALESCE((SELECT sum(days) FROM (SELECT * FROM hr_allocation WHERE ${aScope.sql}) a WHERE a.employee_id = $1 AND a.type_id = t.id AND a.valid_from <= $2::date AND (a.valid_to IS NULL OR a.valid_to >= $2::date)), 0)::numeric(8,2)::text AS allocated,
              COALESCE((SELECT sum(days) FROM (SELECT * FROM hr_leave WHERE ${lScope.sql}) l WHERE l.employee_id = $1 AND l.type_id = t.id AND l.state = 'approved'), 0)::numeric(8,2)::text AS taken,
              COALESCE((SELECT sum(days) FROM (SELECT * FROM hr_leave WHERE ${lScope.sql}) l WHERE l.employee_id = $1 AND l.type_id = t.id AND l.state = 'requested'), 0)::numeric(8,2)::text AS pending
         FROM hr_leave_type t WHERE t.is_active ORDER BY t.name`,
      [employeeId, today, ...aScope.params, ...lScope.params],
    );
    const out: Balance[] = [];
    for (const x of r.rows) out.push({ ...x, remaining: (await tx.query("SELECT ($1::numeric - $2::numeric - $3::numeric)::numeric(8,2)::text AS r", [x.allocated, x.taken, x.pending])).rows[0].r });
    return out;
  });
}

export async function listAllocations(ctx: Ctx, employeeId?: string): Promise<(Allocation & { type_name: string; employee_name: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ALLOC, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ALLOC, "read", 2);
    return (await tx.query(
      `SELECT a.id, a.employee_id, a.user_id, a.type_id, a.days::text, a.valid_from::text, a.valid_to::text, a.note, a.created_at::text, t.name AS type_name, e.name AS employee_name
         FROM (SELECT * FROM hr_allocation WHERE ${scope.sql}) a JOIN hr_leave_type t ON t.id = a.type_id JOIN hr_employee e ON e.id = a.employee_id
        WHERE ($1::uuid IS NULL OR a.employee_id = $1) ORDER BY a.valid_from DESC, e.name`, [employeeId ?? null, ...scope.params])).rows;
  });
}

// ---------------------------------------------------------------- time off requests

const leaveInput = z.object({
  employeeId: optId,
  typeId: uuid("Choose the kind of leave."),
  dateFrom: isoDate,
  dateTo: isoDate.optional(),
  halfDay: z.boolean().optional(),
  reason: text(500),
});
export type LeaveInput = z.input<typeof leaveInput>;

/**
 * Ask for time off, for yourself or (with the right) for someone else. Days are counted without weekends and company holidays.
 * Leave that needs an allocation can't go beyond what is left. A kind that needs no approval is approved straight away.
 */
export async function requestLeave(ctx: Ctx, raw: LeaveInput): Promise<Leave> {
  const d = check(leaveInput, raw, UserError);
  const to = d.dateTo ?? d.dateFrom;
  if (to < d.dateFrom) throw new UserError("The last day can't be before the first day.");
  if (d.halfDay && to !== d.dateFrom) throw new UserError("A half day is one day only.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LEAVE, "create");
    const mine = (await tx.query("SELECT id FROM hr_employee WHERE user_id = $1", [ctx.userId])).rows[0]?.id as string | undefined;
    const employeeId = d.employeeId ?? mine;
    if (!employeeId) throw new UserError("You are not on the people list yet. Ask HR to add you, or choose who this is for.");
    const emp = await getRow<Employee>(tx, ctx, catalogue, EMP, employeeId);
    if (emp.state !== "active") throw new UserError("This person has left.");
    if (employeeId !== mine) await assertCanActAt(tx, ctx, catalogue, LEAVE, "approve", null); // asking on someone's behalf is for approvers and HR
    const type = (await tx.query("SELECT needs_approval, needs_allocation, is_active FROM hr_leave_type WHERE id = $1", [d.typeId])).rows[0];
    if (!type || !type.is_active) throw new UserError("That kind of leave isn't available.");
    const days = await workingDaysTx(tx, d.dateFrom, to, d.halfDay ?? false);
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`leave:${employeeId}`]);
    const clash = await tx.query("SELECT number FROM hr_leave WHERE employee_id = $1 AND state IN ('requested', 'approved') AND date_from <= $3::date AND date_to >= $2::date LIMIT 1", [employeeId, d.dateFrom, to]);
    if (clash.rowCount) throw new UserError(`That overlaps with ${clash.rows[0].number}, which is already requested or approved.`);
    if (type.needs_allocation) {
      const left = await balanceTx(tx, employeeId, d.typeId, d.dateFrom);
      if (Number(left.remaining) < Number(days)) throw new UserError(`That is ${days} day(s) but only ${left.remaining} are left of this leave.`);
    }
    const manager = emp.manager_id ? ((await tx.query("SELECT user_id FROM hr_employee WHERE id = $1", [emp.manager_id])).rows[0]?.user_id as string | null) : null;
    const auto = !type.needs_approval;
    const leave = await insertRow<Leave>(tx, ctx, catalogue, LEAVE, {
      number: await nextNumber(tx, ctx.tenantId, "hr.leave", "TO"), employee_id: employeeId, user_id: emp.user_id, approver_id: manager, type_id: d.typeId, date_from: d.dateFrom, date_to: to,
      half_day: d.halfDay ?? false, days, reason: d.reason ?? null, state: auto ? "approved" : "requested", decided_by: auto ? ctx.userId : null, decided_at: auto ? new Date().toISOString() : null, created_by: ctx.userId,
    });
    if (auto) await emit(tx, ctx, "hr.leave.approved", { leaveId: leave.id, employeeId, days });
    return leave;
  }).catch(friendly);
}

/** A team lead or HR decides. Nobody decides their own request. A refusal needs a reason; an approval is rechecked against what is left. */
export async function decideLeave(ctx: Ctx, id: string, decision: "approve" | "refuse", note?: string): Promise<Leave> {
  const reason = (note ?? "").trim();
  if (decision === "refuse" && !reason) throw new UserError("Say why the request is refused.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, LEAVE, "approve", null);
    await assertRowAccess(tx, ctx, catalogue, LEAVE, "write", id);
    const l = await getRow<Leave>(tx, ctx, catalogue, LEAVE, id);
    if (l.state !== "requested") throw new UserError("This request has already been decided or cancelled.");
    if (l.user_id === ctx.userId) throw new UserError("You can't decide your own request. Ask your manager or HR.");
    if (decision === "approve") {
      const type = (await tx.query("SELECT needs_allocation FROM hr_leave_type WHERE id = $1", [l.type_id])).rows[0];
      if (type?.needs_allocation) {
        // The request already counts as pending in the balance; if the balance is below zero the allocation was cut since it was asked for.
        const b = await balanceTx(tx, l.employee_id, l.type_id, l.date_from);
        if (Number(b.remaining) < 0) throw new UserError("There isn't enough leave left to approve this.");
      }
    }
    const row = await updateRow<Leave>(tx, ctx, catalogue, LEAVE, id, { state: decision === "approve" ? "approved" : "refused", decided_by: ctx.userId, decided_at: new Date().toISOString(), decision_note: reason || null });
    if (decision === "approve") await emit(tx, ctx, "hr.leave.approved", { leaveId: id, employeeId: l.employee_id, days: l.days });
    return row;
  }).catch(friendly);
}

/** The person cancels their own request or approved leave that has not started; HR can cancel any. */
export async function cancelLeave(ctx: Ctx, id: string): Promise<Leave> {
  return withTenant(ctx.tenantId, async (tx) => {
    const l = await getRow<Leave>(tx, ctx, catalogue, LEAVE, id);
    if (l.state === "cancelled" || l.state === "refused") throw new UserError("This request is already closed.");
    const today = new Date().toISOString().slice(0, 10);
    const officer = await assertCanActAt(tx, ctx, catalogue, LEAVE, "approve", null).then(() => true, () => false);
    if (!officer && l.user_id !== ctx.userId) throw new UserError("Only the person or HR can cancel this.");
    if (l.state === "approved" && l.date_from < today && !officer) throw new UserError("This leave has already started. Ask HR to change it.");
    const row = await updateRow<Leave>(tx, ctx, catalogue, LEAVE, id, { state: "cancelled" });
    if (l.state === "approved") await emit(tx, ctx, "hr.leave.cancelled", { leaveId: id, employeeId: l.employee_id, days: l.days });
    return row;
  });
}

export interface LeaveFilter { id?: string; q?: string; employeeId?: string; mine?: boolean; toDecide?: boolean; states?: Leave["state"][]; from?: string; to?: string; page?: number; pageSize?: number }

export async function listLeave(ctx: Ctx, f: LeaveFilter = {}): Promise<{ rows: LeaveRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LEAVE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LEAVE, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`l.id = $${params.push(f.id)}`);
    if (f.employeeId) w.push(`l.employee_id = $${params.push(f.employeeId)}`);
    if (f.mine) w.push(`l.user_id = $${params.push(ctx.userId)}`);
    if (f.toDecide) w.push(`l.state = 'requested' AND l.user_id IS DISTINCT FROM $${params.push(ctx.userId)}`);
    if (f.states?.length) w.push(`l.state = ANY($${params.push(f.states)}::text[])`);
    if (f.from) w.push(`l.date_to >= $${params.push(f.from)}::date`);
    if (f.to) w.push(`l.date_from <= $${params.push(f.to)}::date`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(e.name ILIKE ${q} OR l.number ILIKE ${q} OR t.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM hr_leave WHERE ${scope.sql}) l JOIN hr_employee e ON e.id = l.employee_id JOIN hr_leave_type t ON t.id = l.type_id LEFT JOIN app_user u ON u.id = l.approver_id LEFT JOIN hr_department d ON d.id = e.department_id`;
    const rows = await tx.query(
      `SELECT l.id, l.number, l.employee_id, l.user_id, l.approver_id, l.type_id, l.date_from::text, l.date_to::text, l.half_day, l.days::text, l.reason, l.state, l.decided_by, l.decided_at::text, l.decision_note, l.created_by, l.created_at::text, l.updated_at::text,
              e.name AS employee_name, t.name AS type_name, u.name AS approver_name, d.name AS department_name
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY l.date_from DESC, l.created_at DESC, l.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as LeaveRow[], total: total.rows[0].n };
  });
}

export async function getLeave(ctx: Ctx, id: string): Promise<LeaveRow> {
  const r = (await listLeave(ctx, { id, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That request doesn't exist.");
  return r;
}

/** Who is out on a given day (approved leave), for the directory and the home page. */
export async function whoIsOut(ctx: Ctx, day: string = new Date().toISOString().slice(0, 10)): Promise<{ employee_id: string; employee_name: string; type_name: string; date_to: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EMP, "read");
    // Leave details are private, so this answers from approved leave through trusted code and shows only name, kind and return day.
    return (await tx.query(
      `SELECT e.id AS employee_id, e.name AS employee_name, t.name AS type_name, l.date_to::text FROM hr_leave l JOIN hr_employee e ON e.id = l.employee_id JOIN hr_leave_type t ON t.id = l.type_id
        WHERE l.state = 'approved' AND l.date_from <= $1::date AND l.date_to >= $1::date AND e.state = 'active' ORDER BY e.name`, [day])).rows;
  });
}
