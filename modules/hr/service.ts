import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, assertRowAccess, can, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const EMP = "hr.employee";
const PRIV = "hr.private";
const DEPT = "hr.department";
const JOB = "hr.job";
const LTYPE = "hr.leave_type";
const ALLOC = "hr.allocation";
const HOLIDAY = "hr.holiday";
const LEAVE = "hr.leave";

export interface Department { id: string; name: string; manager_id: string | null; manager_name: string | null; manager_photo: string | null; parent_id: string | null; color: number; full_name: string }
export interface Job { id: string; name: string; department_id: string | null; description: string | null }
export interface Employee {
  id: string; number: string; name: string; user_id: string | null; job_id: string | null; department_id: string | null; manager_id: string | null;
  work_email: string | null; work_phone: string | null; timezone: string | null; hr_responsible_id: string | null; leave_approver_id: string | null; expense_approver_id: string | null; badge_id: string | null; work_mobile: string | null; work_location_id: string | null; type_id: string | null; departure_reason_id: string | null; departure_note: string | null; job_title: string | null; tags: string[]; photo: string | null; hire_date: string | null; loc_mon: string | null; loc_tue: string | null; loc_wed: string | null; loc_thu: string | null; loc_fri: string | null; loc_sat: string | null; loc_sun: string | null; state: "active" | "left"; left_on: string | null; created_by: string; created_at: string; updated_at: string;
}
export interface EmployeeRow extends Employee { job_name: string | null; department_name: string | null; manager_name: string | null; manager_photo: string | null; work_location_name: string | null; type_name: string | null; departure_reason_name: string | null; reports: number; /** "present" (checked in now), "leave" (approved time off today), "absent" otherwise. */ presence: "present" | "leave" | "absent"; leave_type_name: string | null; /** Day and month, only when the person chose to share it. */ public_birthday: string | null }
export type LeaveApproval = "none" | "manager" | "hr" | "both";
export interface LeaveType { id: string; name: string; paid: boolean; needs_approval: boolean; needs_allocation: boolean; is_active: boolean; /** Who approves: nobody, the time-off approver, HR, or the approver then HR. */ approval: LeaveApproval; needs_document: boolean; allow_negative: boolean; max_negative: string; count_calendar_days: boolean; color: number }
export interface Allocation { id: string; employee_id: string; user_id: string | null; type_id: string; days: string; valid_from: string; valid_to: string | null; note: string | null; created_at: string }
export interface Holiday { id: string; day: string; name: string }
export interface Leave {
  id: string; number: string; employee_id: string; user_id: string | null; approver_id: string | null; type_id: string; date_from: string; date_to: string; half_day: boolean; half_day_period: "am" | "pm" | null; days: string; reason: string | null;
  /** "second": the approver said yes and HR still has to validate. */
  state: "requested" | "second" | "approved" | "refused" | "cancelled"; first_approved_by: string | null; first_approved_at: string | null; decided_by: string | null; decided_at: string | null; decision_note: string | null; created_by: string; created_at: string; updated_at: string;
}
export interface LeaveRow extends Leave { employee_name: string; type_name: string; approver_name: string | null; department_name: string | null; type_color: number; approval: LeaveApproval; needs_document: boolean; has_document: boolean }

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
    return (await tx.query(
      `WITH RECURSIVE tree AS (
         SELECT id, name::text AS full_name FROM hr_department WHERE parent_id IS NULL
         UNION ALL SELECT d.id, t.full_name || ' / ' || d.name FROM hr_department d JOIN tree t ON d.parent_id = t.id)
       SELECT d.id, d.name, d.manager_id, m.name AS manager_name, m.photo AS manager_photo, d.parent_id, d.color, COALESCE(t.full_name, d.name) AS full_name
         FROM hr_department d LEFT JOIN hr_employee m ON m.id = d.manager_id LEFT JOIN tree t ON t.id = d.id ORDER BY COALESCE(t.full_name, d.name)`,
    )).rows as Department[];
  });
export async function saveDepartment(ctx: Ctx, input: { id?: string; name: string; managerId?: string | null; parentId?: string | null; color?: number | string }): Promise<Department> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a department name.").max(80), managerId: optId, parentId: optId, color: z.coerce.number().int().min(0).max(5).optional() }), input, UserError);
  const vals: Record<string, unknown> = { name: d.name };
  if (d.managerId !== undefined) vals.manager_id = d.managerId;
  if (d.parentId !== undefined) vals.parent_id = d.parentId;
  if (d.color !== undefined) vals.color = d.color;
  return withTenant(ctx.tenantId, async (tx) => {
    if (d.id && d.parentId) {
      if (d.parentId === d.id) throw new UserError("A department can't sit under itself.");
      // No loops: the chosen parent must not already be under this department.
      const loop = await tx.query("WITH RECURSIVE up(id) AS (SELECT $1::uuid UNION SELECT p.parent_id FROM hr_department p JOIN up ON p.id = up.id WHERE p.parent_id IS NOT NULL) SELECT 1 FROM up WHERE id = $2", [d.parentId, d.id]);
      if (loop.rowCount) throw new UserError("That would make a loop: the chosen parent already sits under this department.");
    }
    return d.id ? updateRow<Department>(tx, ctx, catalogue, DEPT, d.id, vals) : insertRow<Department>(tx, ctx, catalogue, DEPT, vals);
  }).catch(friendly);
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
  workMobile: text(40),
  timezone: text(60),
  hrResponsibleId: optId,
  leaveApproverId: optId,
  expenseApproverId: optId,
  badgeId: text(40),
  workLocationId: optId,
  typeId: optId,
  jobTitle: text(120),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional(),
  photo: z.union([z.literal(""), z.null(), z.string().max(150000).regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, "Choose a picture file.")]).transform((v) => v || null).optional(),
  hireDate: optDate,
  /** Work location per weekday, Monday first; empty means the usual one. */
  weekLocations: z.array(optId).length(7).optional(),
});
export type EmployeeInput = z.input<typeof employeeInput>;

export const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

function employeeColumns(d: Partial<z.output<typeof employeeInput>>): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("name", d.name); set("user_id", d.userId); set("job_id", d.jobId); set("department_id", d.departmentId); set("manager_id", d.managerId); set("work_email", d.workEmail); set("work_phone", d.workPhone); set("work_mobile", d.workMobile); set("timezone", d.timezone); set("hr_responsible_id", d.hrResponsibleId); set("leave_approver_id", d.leaveApproverId); set("expense_approver_id", d.expenseApproverId); set("badge_id", d.badgeId); set("work_location_id", d.workLocationId); set("type_id", d.typeId); set("job_title", d.jobTitle); set("tags", d.tags); set("photo", d.photo); set("hire_date", d.hireDate);
  if (d.weekLocations) WEEK.forEach((day, i) => { c[`loc_${day}`] = d.weekLocations![i] ?? null; });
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
export async function setEmployeeState(ctx: Ctx, id: string, state: "active" | "left", on?: string, leaving?: { reasonId?: string | null; note?: string | null }): Promise<Employee> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Employee>(tx, ctx, catalogue, EMP, id);
    if (cur.state === state) throw new UserError(state === "left" ? "This person has already left." : "This person is already active.");
    const when = on ? check(isoDate, on, UserError) : new Date().toISOString().slice(0, 10);
    if (state === "left") await tx.query("UPDATE hr_leave SET state = 'cancelled', updated_at = now() WHERE employee_id = $1 AND state = 'requested'", [id]);
    const why = check(z.object({ reasonId: optId, note: text(500) }), leaving ?? {}, UserError);
    return updateRow<Employee>(tx, ctx, catalogue, EMP, id, { state, left_on: state === "left" ? when : null, departure_reason_id: state === "left" ? why.reasonId ?? null : null, departure_note: state === "left" ? why.note ?? null : null });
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

export interface EmployeeFilter { id?: string; q?: string; state?: "active" | "left"; states?: ("active" | "left")[]; presence?: ("present" | "leave" | "absent")[]; /** Passport, visa or work permit running out within 60 days. */ papersExpiring?: boolean; names?: string[]; managers?: string[]; departments?: string[]; jobs?: string[]; tags?: string[]; skills?: string[]; departmentId?: string; jobId?: string; managerId?: string; userId?: string; page?: number; pageSize?: number }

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
    const like = (v: string) => `%${v.trim().replace(/[\\%_]/g, "\\$&")}%`;
    const anyOf = (vals: string[] | undefined, sql: (p: string) => string) => { if (vals?.length) w.push(`(${vals.map((v) => sql(`$${params.push(like(v))}`)).join(" OR ")})`); };
    anyOf(f.names, (p) => `(e.name ILIKE ${p} OR e.number ILIKE ${p})`);
    anyOf(f.managers, (p) => `m.name ILIKE ${p}`);
    anyOf(f.departments, (p) => `d.name ILIKE ${p}`);
    anyOf(f.jobs, (p) => `(j.name ILIKE ${p} OR e.job_title ILIKE ${p})`);
    anyOf(f.tags, (p) => `EXISTS (SELECT 1 FROM unnest(e.tags) tg WHERE tg ILIKE ${p})`);
    anyOf(f.skills, (p) => `EXISTS (SELECT 1 FROM hr_employee_skill es JOIN hr_skill sk ON sk.id = es.skill_id WHERE es.employee_id = e.id AND sk.name ILIKE ${p})`);
    if (f.states?.length) w.push(`e.state = ANY($${params.push(f.states)}::text[])`);
    if (f.presence?.length) w.push(`(CASE WHEN pr.present THEN 'present' WHEN lv.type_name IS NOT NULL THEN 'leave' ELSE 'absent' END) = ANY($${params.push(f.presence)}::text[])`);
    if (f.papersExpiring) {
      // Private details: answer only from the rows this person may read (their own, or everyone's for HR).
      const ps = await scopedWhere(tx, ctx, catalogue, PRIV, "read", params.length + 1);
      params.push(...ps.params);
      if (!(await can(tx, ctx, catalogue, PRIV, "read"))) w.push("FALSE");
      else w.push(`EXISTS (SELECT 1 FROM (SELECT * FROM hr_employee_private WHERE ${ps.sql}) p WHERE p.employee_id = e.id AND LEAST(p.passport_expiry, p.visa_expiry, p.work_permit_expiry) < current_date + 60)`);
    }
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(e.name ILIKE ${q} OR e.number ILIKE ${q} OR e.work_email ILIKE ${q} OR j.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    // Colleagues see that someone is on time off, not which kind (sick leave is private): the kind shows only where the reader may read the request.
    const ls = await scopedWhere(tx, ctx, catalogue, LEAVE, "read", params.length + 1);
    params.push(...ls.params);
    const leaveReadable = (await can(tx, ctx, catalogue, LEAVE, "read")) ? `l.id IN (SELECT id FROM hr_leave WHERE ${ls.sql})` : "FALSE";
    const src = `(SELECT * FROM hr_employee WHERE ${scope.sql}) e LEFT JOIN hr_job j ON j.id = e.job_id LEFT JOIN hr_department d ON d.id = e.department_id LEFT JOIN hr_employee m ON m.id = e.manager_id LEFT JOIN hr_work_location wl ON wl.id = e.work_location_id LEFT JOIN hr_employee_type et ON et.id = e.type_id LEFT JOIN hr_departure_reason dr ON dr.id = e.departure_reason_id
      LEFT JOIN LATERAL (SELECT true AS present FROM hr_attendance a WHERE a.employee_id = e.id AND a.check_out IS NULL LIMIT 1) pr ON true
      LEFT JOIN LATERAL (SELECT t.name AS type_name, CASE WHEN ${leaveReadable} THEN t.name END AS shown_type FROM hr_leave l JOIN hr_leave_type t ON t.id = l.type_id WHERE l.employee_id = e.id AND l.state = 'approved' AND current_date BETWEEN l.date_from AND l.date_to LIMIT 1) lv ON true`;
    const rows = await tx.query(
      `SELECT e.id, e.number, e.name, e.user_id, e.job_id, e.department_id, e.manager_id, e.work_email, e.work_phone, e.timezone, e.hr_responsible_id, e.leave_approver_id, e.expense_approver_id, e.badge_id, e.work_mobile, e.work_location_id, e.type_id, e.departure_reason_id, e.departure_note, e.job_title, e.tags, e.photo, e.hire_date::text, e.loc_mon, e.loc_tue, e.loc_wed, e.loc_thu, e.loc_fri, e.loc_sat, e.loc_sun, e.state, e.left_on::text, e.created_by, e.created_at::text, e.updated_at::text,
              j.name AS job_name, d.name AS department_name, m.name AS manager_name, m.photo AS manager_photo, wl.name AS work_location_name, et.name AS type_name, dr.name AS departure_reason_name, (SELECT count(*)::int FROM hr_employee r WHERE r.manager_id = e.id AND r.state = 'active') AS reports,
              CASE WHEN pr.present THEN 'present' WHEN lv.type_name IS NOT NULL THEN 'leave' ELSE 'absent' END AS presence, lv.shown_type AS leave_type_name,
              (SELECT to_char(p.birthday, 'DD Mon') FROM hr_employee_private p WHERE p.employee_id = e.id AND p.birthday_public) AS public_birthday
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

export interface PrivateInfo { legal_name: string | null; place_of_birth: string | null; gender: string | null; nationality: string | null; marital_status: string | null; children: number | null; certificate_level: string | null; field_of_study: string | null; passport_no: string | null; visa_no: string | null; work_permit_no: string | null; home_work_distance: string | null; passport_expiry: string | null; visa_expiry: string | null; work_permit_expiry: string | null; country_of_birth: string | null; spouse_name: string | null; spouse_birthday: string | null; disabled: boolean; birthday_public: boolean; id: string; employee_id: string; birthday: string | null; private_email: string | null; private_phone: string | null; address: string | null; national_id: string | null; bank_account: string | null; emergency_name: string | null; emergency_phone: string | null; notes: string | null }

/** Private details: only the person themselves and HR officers can read or change them. */
export async function getPrivate(ctx: Ctx, employeeId: string): Promise<PrivateInfo | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PRIV, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, PRIV, "read", 2);
    const r = await tx.query(`SELECT id, employee_id, birthday::text, private_email, private_phone, address, national_id, bank_account, emergency_name, emergency_phone, notes, legal_name, place_of_birth, gender, nationality, marital_status, children, certificate_level, field_of_study, passport_no, visa_no, work_permit_no, home_work_distance::text, passport_expiry::text, visa_expiry::text, work_permit_expiry::text, country_of_birth, spouse_name, spouse_birthday::text, disabled, birthday_public FROM (SELECT * FROM hr_employee_private WHERE ${scope.sql}) p WHERE employee_id = $1`, [employeeId, ...scope.params]);
    return (r.rows[0] as PrivateInfo | undefined) ?? null;
  });
}

const privateInput = z.object({
  birthday: optDate, privateEmail: text(200), privatePhone: text(40), address: text(500), nationalId: text(60), bankAccount: text(80), emergencyName: text(120), emergencyPhone: text(40), notes: text(2000),
  legalName: text(160), placeOfBirth: text(120), gender: z.enum(["male", "female", "other", ""]).transform((v) => v || null).optional(), nationality: text(80),
  maritalStatus: z.enum(["single", "married", "cohabitant", "widower", "divorced", ""]).transform((v) => v || null).optional(),
  children: z.union([z.literal(""), z.coerce.number().int().min(0).max(30)]).transform((v) => (v === "" ? null : v)).optional(),
  certificateLevel: text(80), fieldOfStudy: text(120), passportNo: text(60), visaNo: text(60), workPermitNo: text(60),
  homeWorkDistance: z.union([z.literal(""), z.coerce.number().min(0).max(99999)]).transform((v) => (v === "" ? null : v)).optional(),
  passportExpiry: optDate, visaExpiry: optDate, workPermitExpiry: optDate, countryOfBirth: text(80), spouseName: text(160), spouseBirthday: optDate,
  disabled: z.boolean().optional(), birthdayPublic: z.boolean().optional(),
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
    set("legal_name", d.legalName); set("place_of_birth", d.placeOfBirth); set("gender", d.gender); set("nationality", d.nationality); set("marital_status", d.maritalStatus); set("children", d.children);
    set("certificate_level", d.certificateLevel); set("field_of_study", d.fieldOfStudy); set("passport_no", d.passportNo); set("visa_no", d.visaNo); set("work_permit_no", d.workPermitNo); set("home_work_distance", d.homeWorkDistance);
    set("passport_expiry", d.passportExpiry); set("visa_expiry", d.visaExpiry); set("work_permit_expiry", d.workPermitExpiry); set("country_of_birth", d.countryOfBirth);
    set("spouse_name", d.spouseName); set("spouse_birthday", d.spouseBirthday); set("disabled", d.disabled); set("birthday_public", d.birthdayPublic);
    await updateRow(tx, ctx, catalogue, PRIV, row.id as string, vals);
  });
}

// ---------------------------------------------------------------- leave types, holidays, weekend

export const listLeaveTypes = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LTYPE, "read");
    return (await tx.query("SELECT id, name, paid, needs_approval, needs_allocation, is_active, approval, needs_document, allow_negative, max_negative::text, count_calendar_days, color FROM hr_leave_type WHERE ($1::boolean OR is_active) ORDER BY name", [includeInactive])).rows as LeaveType[];
  });

export interface LeaveTypeInput {
  id?: string; name: string; paid?: boolean; needsApproval?: boolean; needsAllocation?: boolean; isActive?: boolean;
  approval?: LeaveApproval; needsDocument?: boolean; allowNegative?: boolean; maxNegative?: string | number; countCalendarDays?: boolean; color?: number;
}
export async function saveLeaveType(ctx: Ctx, input: LeaveTypeInput): Promise<LeaveType> {
  const d = check(z.object({
    id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(60), paid: z.boolean().optional(), needsApproval: z.boolean().optional(), needsAllocation: z.boolean().optional(), isActive: z.boolean().optional(),
    approval: z.enum(["none", "manager", "hr", "both"]).optional(), needsDocument: z.boolean().optional(), allowNegative: z.boolean().optional(),
    maxNegative: decimal({ int: 4, frac: 2, min: "zero", message: "Enter how many days below zero are allowed." }).optional(), countCalendarDays: z.boolean().optional(), color: z.coerce.number().int().min(0).max(9).optional(),
  }), input, UserError);
  // "Needs approval" is the older switch; the approval choice wins, and the switch follows it.
  const approval = d.approval ?? (d.needsApproval === undefined ? undefined : d.needsApproval ? "manager" : "none");
  return withTenant(ctx.tenantId, (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.paid !== undefined) vals.paid = d.paid;
    if (approval !== undefined) { vals.approval = approval; vals.needs_approval = approval !== "none"; }
    if (d.needsDocument !== undefined) vals.needs_document = d.needsDocument;
    if (d.allowNegative !== undefined) vals.allow_negative = d.allowNegative;
    if (d.maxNegative !== undefined) vals.max_negative = d.maxNegative;
    if (d.countCalendarDays !== undefined) vals.count_calendar_days = d.countCalendarDays;
    if (d.color !== undefined) vals.color = d.color;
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
async function workingDaysTx(tx: Tx, from: string, to: string, half: boolean, calendarDays = false): Promise<string> {
  const r = await tx.query(
    `SELECT count(*)::int AS n FROM generate_series($1::date, $2::date, interval '1 day') g(d)
      WHERE $4::boolean OR (NOT (extract(dow FROM g.d)::int = ANY($3::int[])) AND NOT EXISTS (SELECT 1 FROM hr_holiday h WHERE h.day = g.d::date))`,
    [from, to, await weekendTx(tx), calendarDays],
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
              COALESCE((SELECT sum(days) FROM hr_leave l WHERE l.employee_id = $1 AND l.type_id = $2 AND l.state IN ('requested', 'second')), 0)::numeric(8,2) AS pending`,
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
              COALESCE((SELECT sum(days) FROM (SELECT * FROM hr_leave WHERE ${lScope.sql}) l WHERE l.employee_id = $1 AND l.type_id = t.id AND l.state IN ('requested', 'second')), 0)::numeric(8,2)::text AS pending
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
  /** Which half of the day, for a half day. */
  halfDayPeriod: z.enum(["am", "pm"]).optional(),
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
    const type = (await tx.query("SELECT approval, needs_allocation, is_active, allow_negative, max_negative::text, count_calendar_days FROM hr_leave_type WHERE id = $1", [d.typeId])).rows[0];
    if (!type || !type.is_active) throw new UserError("That kind of leave isn't available.");
    const days = await workingDaysTx(tx, d.dateFrom, to, d.halfDay ?? false, type.count_calendar_days);
    // Mandatory days: nobody may take time off then, except when HR enters it.
    if (!(await can(tx, ctx, catalogue, LEAVE, "validate"))) {
      const md = await tx.query(
        `WITH RECURSIVE up AS (SELECT id, parent_id FROM hr_department WHERE id = $3 UNION ALL SELECT d.id, d.parent_id FROM hr_department d JOIN up ON d.id = up.parent_id)
         SELECT name, date_from::text FROM hr_mandatory_day m WHERE m.date_from <= $2::date AND m.date_to >= $1::date AND (m.department_id IS NULL OR m.department_id IN (SELECT id FROM up)) ORDER BY date_from LIMIT 1`,
        [d.dateFrom, to, emp.department_id]);
      if (md.rowCount) throw new UserError(`${md.rows[0].date_from} is a mandatory day (${md.rows[0].name}), so time off can't be taken then. Ask HR if it must be.`);
    }
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`leave:${employeeId}`]);
    const clash = await tx.query("SELECT number FROM hr_leave WHERE employee_id = $1 AND state IN ('requested', 'second', 'approved') AND date_from <= $3::date AND date_to >= $2::date LIMIT 1", [employeeId, d.dateFrom, to]);
    if (clash.rowCount) throw new UserError(`That overlaps with ${clash.rows[0].number}, which is already requested or approved.`);
    if (type.needs_allocation) {
      const left = await balanceTx(tx, employeeId, d.typeId, d.dateFrom);
      // The balance may go below zero only as far as the kind of leave allows.
      const floor = type.allow_negative ? (await tx.query("SELECT ($1::numeric - $2::numeric + $3::numeric) < 0 AS short", [left.remaining, days, type.max_negative])).rows[0].short : (await tx.query("SELECT $1::numeric < $2::numeric AS short", [left.remaining, days])).rows[0].short;
      if (floor) throw new UserError(`That is ${days} day(s) but only ${left.remaining} are left of this leave.`);
    }
    // The person named as time-off approver decides, else the manager.
    const decider = emp.leave_approver_id ?? emp.manager_id;
    const manager = decider ? ((await tx.query("SELECT user_id FROM hr_employee WHERE id = $1", [decider])).rows[0]?.user_id as string | null) : null;
    const auto = type.approval === "none";
    const leave = await insertRow<Leave>(tx, ctx, catalogue, LEAVE, {
      number: await nextNumber(tx, ctx.tenantId, "hr.leave", "TO"), employee_id: employeeId, user_id: emp.user_id, approver_id: type.approval === "hr" ? null : manager, type_id: d.typeId, date_from: d.dateFrom, date_to: to,
      half_day: d.halfDay ?? false, half_day_period: d.halfDay ? d.halfDayPeriod ?? "am" : null, days, reason: d.reason ?? null, state: auto ? "approved" : "requested", decided_by: auto ? ctx.userId : null, decided_at: auto ? new Date().toISOString() : null, created_by: ctx.userId,
    });
    if (auto) await emit(tx, ctx, "hr.leave.approved", { leaveId: leave.id, employeeId, days });
    return leave;
  }).catch(friendly);
}

/**
 * A team lead or HR decides. Nobody decides their own request. A refusal needs a reason; an approval is rechecked against what is left.
 * The kind of leave says who approves: the time-off approver, HR (people holding "validate"), or the approver first and HR second.
 * HR may approve any step outright.
 */
export async function decideLeave(ctx: Ctx, id: string, decision: "approve" | "refuse", note?: string): Promise<Leave> {
  const reason = (note ?? "").trim();
  if (decision === "refuse" && !reason) throw new UserError("Say why the request is refused.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, LEAVE, "approve", null);
    await assertRowAccess(tx, ctx, catalogue, LEAVE, "write", id);
    const l = await getRow<Leave>(tx, ctx, catalogue, LEAVE, id);
    if (l.state !== "requested" && l.state !== "second") throw new UserError("This request has already been decided or cancelled.");
    if (l.user_id === ctx.userId) throw new UserError("You can't decide your own request. Ask your manager or HR.");
    const hr = await can(tx, ctx, catalogue, LEAVE, "validate");
    const approval = (await tx.query("SELECT approval FROM hr_leave_type WHERE id = $1", [l.type_id])).rows[0]?.approval as LeaveApproval;
    if (!hr && (l.state === "second" || approval === "hr")) throw new UserError("HR decides this request.");
    if (decision === "approve") {
      const type = (await tx.query("SELECT needs_allocation FROM hr_leave_type WHERE id = $1", [l.type_id])).rows[0];
      if (type?.needs_allocation) {
        // The request already counts as pending in the balance; if the balance is below zero the allocation was cut since it was asked for.
        const b = await balanceTx(tx, l.employee_id, l.type_id, l.date_from);
        if (Number(b.remaining) < 0) throw new UserError("There isn't enough leave left to approve this.");
      }
    }
    if (decision === "approve" && approval === "both" && l.state === "requested" && !hr) {
      // The first of two approvals: HR validates next.
      return updateRow<Leave>(tx, ctx, catalogue, LEAVE, id, { state: "second", first_approved_by: ctx.userId, first_approved_at: new Date().toISOString() });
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

export interface LeaveFilter { id?: string; q?: string; employeeId?: string; mine?: boolean; toDecide?: boolean; /** People whose manager is me. */ team?: boolean; /** People in my department. */ department?: boolean; missingDocument?: boolean; employees?: string[]; types?: string[]; typeIds?: string[]; states?: Leave["state"][]; from?: string; to?: string; page?: number; pageSize?: number }

export async function listLeave(ctx: Ctx, f: LeaveFilter = {}): Promise<{ rows: LeaveRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LEAVE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LEAVE, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`l.id = $${params.push(f.id)}`);
    if (f.employeeId) w.push(`l.employee_id = $${params.push(f.employeeId)}`);
    if (f.mine) w.push(`l.user_id = $${params.push(ctx.userId)}`);
    if (f.toDecide) {
      // HR sees every open step; an approver sees what was sent to them and is theirs to decide.
      const me = `$${params.push(ctx.userId)}`;
      if (await can(tx, ctx, catalogue, LEAVE, "validate")) w.push(`l.state IN ('requested', 'second') AND l.user_id IS DISTINCT FROM ${me}`);
      else w.push(`l.state = 'requested' AND t.approval <> 'hr' AND l.approver_id = ${me} AND l.user_id IS DISTINCT FROM ${me}`);
    }
    if (f.team) w.push(`e.manager_id IN (SELECT id FROM hr_employee WHERE user_id = $${params.push(ctx.userId)})`);
    if (f.department) w.push(`e.department_id IN (SELECT department_id FROM hr_employee WHERE user_id = $${params.push(ctx.userId)})`);
    if (f.missingDocument) w.push("t.needs_document AND NOT EXISTS (SELECT 1 FROM file fl WHERE fl.entity = 'hr.leave' AND fl.record_id = l.id AND fl.deleted_at IS NULL)");
    if (f.typeIds?.length) w.push(`l.type_id = ANY($${params.push(f.typeIds)}::uuid[])`);
    const like = (v: string) => `%${v.trim().replace(/[\\%_]/g, "\\$&")}%`;
    if (f.employees?.length) w.push(`(${f.employees.map((v) => `e.name ILIKE $${params.push(like(v))}`).join(" OR ")})`);
    if (f.types?.length) w.push(`(${f.types.map((v) => `t.name ILIKE $${params.push(like(v))}`).join(" OR ")})`);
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
      `SELECT l.id, l.number, l.employee_id, l.user_id, l.approver_id, l.type_id, l.date_from::text, l.date_to::text, l.half_day, l.half_day_period, l.days::text, l.reason, l.state, l.first_approved_by, l.first_approved_at::text, l.decided_by, l.decided_at::text, l.decision_note, l.created_by, l.created_at::text, l.updated_at::text,
              e.name AS employee_name, t.name AS type_name, u.name AS approver_name, d.name AS department_name, t.color AS type_color, t.approval, t.needs_document,
              EXISTS (SELECT 1 FROM file fl WHERE fl.entity = 'hr.leave' AND fl.record_id = l.id AND fl.deleted_at IS NULL) AS has_document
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

/** How many people work in each department (and in none), for the filter panel of the directory. */
export async function departmentHeadcount(ctx: Ctx, state: "active" | "left" = "active"): Promise<{ department_id: string | null; n: number }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EMP, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, EMP, "read");
    const r = await tx.query(`SELECT department_id, count(*)::int AS n FROM (SELECT * FROM hr_employee WHERE ${scope.sql}) e WHERE e.state = $${scope.params.length + 1} GROUP BY department_id`, [...scope.params, state]);
    return r.rows as { department_id: string | null; n: number }[];
  });
}


// ---------------------------------------------------------------- lists HR keeps: work locations, employee types, departure reasons

export interface WorkLocation { id: string; name: string; kind: "office" | "home" | "other"; address: string | null; people: number }
export interface Lookup { id: string; name: string; people: number }
const LOC = "hr.work_location";
const ETYPE = "hr.employee_type";
const REASON = "hr.departure_reason";

export const listWorkLocations = (ctx: Ctx): Promise<WorkLocation[]> =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LOC, "read");
    return (await tx.query("SELECT l.id, l.name, l.kind, l.address, (SELECT count(*)::int FROM hr_employee e WHERE e.work_location_id = l.id AND e.state = 'active') AS people FROM hr_work_location l ORDER BY l.name")).rows as WorkLocation[];
  });
export async function saveWorkLocation(ctx: Ctx, input: { id?: string; name: string; kind?: string; address?: string }): Promise<void> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(80), kind: z.enum(["office", "home", "other"]).default("office"), address: text(300) }), input, UserError);
  await withTenant(ctx.tenantId, (tx) => (d.id ? updateRow(tx, ctx, catalogue, LOC, d.id, { name: d.name, kind: d.kind, address: d.address ?? null }) : insertRow(tx, ctx, catalogue, LOC, { name: d.name, kind: d.kind, address: d.address ?? null }))).catch(friendly);
}
export const deleteWorkLocation = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, LOC, id)).catch(friendly);

function lookup(entity: string, table: string, column: string) {
  return {
    list: (ctx: Ctx): Promise<Lookup[]> =>
      withTenant(ctx.tenantId, async (tx) => {
        await assertCan(tx, ctx, catalogue, entity, "read");
        return (await tx.query(`SELECT l.id, l.name, (SELECT count(*)::int FROM hr_employee e WHERE e.${column} = l.id) AS people FROM ${table} l ORDER BY l.name`)).rows as Lookup[];
      }),
    save: async (ctx: Ctx, input: { id?: string; name: string }): Promise<void> => {
      const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(80) }), input, UserError);
      await withTenant(ctx.tenantId, (tx) => (d.id ? updateRow(tx, ctx, catalogue, entity, d.id, { name: d.name }) : insertRow(tx, ctx, catalogue, entity, { name: d.name }))).catch(friendly);
    },
    remove: (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, entity, id)).catch(friendly),
  };
}
export const employeeTypes = lookup(ETYPE, "hr_employee_type", "type_id");
export const departureReasons = lookup(REASON, "hr_departure_reason", "departure_reason_id");

// ---------------------------------------------------------------- mandatory days

const MANDATORY = "hr.mandatory_day";
export interface MandatoryDay { id: string; name: string; date_from: string; date_to: string; department_id: string | null; department_name: string | null; color: number }

/** Days nobody (or nobody in a department) may take off, for a year or all. */
export async function listMandatoryDays(ctx: Ctx, year?: number): Promise<MandatoryDay[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MANDATORY, "read");
    return (await tx.query(
      `SELECT m.id, m.name, m.date_from::text, m.date_to::text, m.department_id, d.name AS department_name, m.color FROM hr_mandatory_day m LEFT JOIN hr_department d ON d.id = m.department_id
        WHERE $1::int IS NULL OR extract(year FROM m.date_from) = $1 OR extract(year FROM m.date_to) = $1 ORDER BY m.date_from`, [year ?? null])).rows as MandatoryDay[];
  });
}

export async function saveMandatoryDay(ctx: Ctx, raw: { id?: string; name: string; dateFrom: string; dateTo?: string; departmentId?: string; color?: number }): Promise<void> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Give it a name.").max(80), dateFrom: isoDate, dateTo: optDate, departmentId: optId, color: z.coerce.number().int().min(0).max(9).optional() }), raw, UserError);
  const to = d.dateTo ?? d.dateFrom;
  if (to < d.dateFrom) throw new UserError("The last day can't be before the first day.");
  await withTenant(ctx.tenantId, async (tx) => {
    const cols = { name: d.name, date_from: d.dateFrom, date_to: to, department_id: d.departmentId ?? null, color: d.color ?? 1 };
    if (d.id) await updateRow(tx, ctx, catalogue, MANDATORY, d.id, cols);
    else await insertRow(tx, ctx, catalogue, MANDATORY, cols);
  });
}

export const deleteMandatoryDay = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, MANDATORY, id));

// ---------------------------------------------------------------- calendars

export interface LeaveSpan {
  /** Id, kind and colour are null where the reader may not read the request: colleagues see that someone is off, not why. */
  id: string | null; employee_id: string; employee_name: string; department_name: string | null; type_name: string | null; color: number | null; date_from: string; date_to: string; half_day: boolean; state: Leave["state"] }

/**
 * Who is off between two dates, for the team calendar. Everyone's approved time off is shown (as on the directory's "out today"),
 * through trusted code and without reasons; requests still waiting show only where this person may read them.
 */
export async function leaveCalendar(ctx: Ctx, from: string, to: string, departmentId?: string): Promise<LeaveSpan[]> {
  const d = check(z.object({ from: isoDate, to: isoDate, departmentId: optId }), { from, to, departmentId }, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EMP, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, LEAVE, "read", 4);
    const readable = (await can(tx, ctx, catalogue, LEAVE, "read")) ? `l.id IN (SELECT id FROM hr_leave WHERE ${scope.sql})` : "FALSE";
    return (await tx.query(
      `SELECT CASE WHEN ${readable} THEN l.id END AS id, e.id AS employee_id, e.name AS employee_name, dp.name AS department_name,
              CASE WHEN ${readable} THEN t.name END AS type_name, CASE WHEN ${readable} THEN t.color END AS color,
              l.date_from::text, l.date_to::text, l.half_day, l.state
         FROM hr_leave l JOIN hr_employee e ON e.id = l.employee_id JOIN hr_leave_type t ON t.id = l.type_id LEFT JOIN hr_department dp ON dp.id = e.department_id
        WHERE e.state = 'active' AND l.date_from <= $2::date AND l.date_to >= $1::date AND ($3::uuid IS NULL OR e.department_id = $3)
          AND (l.state = 'approved' OR (l.state IN ('requested', 'second') AND ${readable}))
        ORDER BY e.name, l.date_from`, [d.from, d.to, d.departmentId ?? null, ...scope.params])).rows as LeaveSpan[];
  });
}
