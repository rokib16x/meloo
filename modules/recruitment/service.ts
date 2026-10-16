import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, isoDate, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { addNote } from "@/platform/records/chatter";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { createEmployeeTx } from "../hr/service";

const OPENING = "recruitment.opening";
const APPLICANT = "recruitment.applicant";
const STAGE = "recruitment.stage";

export interface Stage { id: string; name: string; seq: number; is_hired: boolean }
export interface Opening { id: string; name: string; job_id: string | null; department_id: string | null; recruiter_id: string | null; positions: number; description: string | null; state: "open" | "closed"; created_at: string; updated_at: string }
export interface OpeningRow extends Opening { job_name: string | null; department_name: string | null; recruiter_name: string | null; active: number; hired: number; refused: number }
export interface Applicant {
  id: string; number: string; opening_id: string; stage_id: string; name: string; email: string | null; phone: string | null; source: string | null; priority: number; expected_salary: string | null; notes: string | null;
  state: "active" | "hired" | "refused"; refuse_reason: string | null; employee_id: string | null; applied_on: string; decided_at: string | null; created_at: string; updated_at: string;
}
export interface ApplicantRow extends Applicant { opening_name: string; stage_name: string; recruiter_name: string | null }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That name is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by applicants or openings.");
  throw err;
};
const optId = z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional();
const text = (max: number) => z.string().trim().max(max).optional().transform((v) => (v === undefined ? undefined : v || null));

// ---------------------------------------------------------------- stages

export const listStages = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, STAGE, "read");
    return (await tx.query("SELECT id, name, seq, is_hired FROM rec_stage ORDER BY seq, name")).rows as Stage[];
  });

export async function saveStage(ctx: Ctx, input: { id?: string; name: string; seq?: number; isHired?: boolean }): Promise<Stage> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a stage name.").max(60), seq: z.number().int().min(0).max(10000).optional(), isHired: z.boolean().optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.seq !== undefined) vals.seq = d.seq;
    if (d.isHired !== undefined) vals.is_hired = d.isHired;
    if (d.id) return updateRow<Stage>(tx, ctx, catalogue, STAGE, d.id, vals);
    const next = (await tx.query("SELECT COALESCE(max(seq), 0) + 10 AS n FROM rec_stage")).rows[0].n;
    return insertRow<Stage>(tx, ctx, catalogue, STAGE, { seq: next, ...vals });
  }).catch(friendly);
}
export const deleteStage = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, STAGE, id)).catch(friendly);

// ---------------------------------------------------------------- openings

const openingInput = z.object({
  name: z.string().trim().min(1, "Name the position.").max(160),
  jobId: optId, departmentId: optId, recruiterId: optId,
  positions: z.number().int().min(1, "At least one position.").max(1000).optional(),
  description: text(8000),
});
export type OpeningInput = z.input<typeof openingInput>;

const openingCols = (d: Partial<z.output<typeof openingInput>>) => {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("name", d.name); set("job_id", d.jobId); set("department_id", d.departmentId); set("recruiter_id", d.recruiterId); set("positions", d.positions); set("description", d.description);
  return c;
};

export async function createOpening(ctx: Ctx, raw: OpeningInput): Promise<Opening> {
  const d = check(openingInput, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => insertRow<Opening>(tx, ctx, catalogue, OPENING, { ...openingCols(d), created_by: ctx.userId })).catch(friendly);
}
export async function updateOpening(ctx: Ctx, id: string, raw: Partial<OpeningInput>): Promise<Opening> {
  const d = check(openingInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, (tx) => updateRow<Opening>(tx, ctx, catalogue, OPENING, id, openingCols(d))).catch(friendly);
}
export async function setOpeningState(ctx: Ctx, id: string, state: "open" | "closed"): Promise<Opening> {
  return withTenant(ctx.tenantId, (tx) => updateRow<Opening>(tx, ctx, catalogue, OPENING, id, { state }));
}
export async function deleteOpening(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const n = (await tx.query("SELECT count(*)::int AS n FROM rec_applicant WHERE opening_id = $1", [id])).rows[0].n as number;
    if (n > 0) throw new UserError("This opening has applicants. Close it instead.");
    await deleteRow(tx, ctx, catalogue, OPENING, id);
  }).catch(friendly);
}

export async function listOpenings(ctx: Ctx, f: { id?: string; state?: "open" | "closed" } = {}): Promise<OpeningRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, OPENING, "read");
    return (await tx.query(
      `SELECT o.id, o.name, o.job_id, o.department_id, o.recruiter_id, o.positions, o.description, o.state, o.created_at::text, o.updated_at::text,
              j.name AS job_name, d.name AS department_name, u.name AS recruiter_name,
              (SELECT count(*)::int FROM rec_applicant a WHERE a.opening_id = o.id AND a.state = 'active') AS active,
              (SELECT count(*)::int FROM rec_applicant a WHERE a.opening_id = o.id AND a.state = 'hired') AS hired,
              (SELECT count(*)::int FROM rec_applicant a WHERE a.opening_id = o.id AND a.state = 'refused') AS refused
         FROM rec_opening o LEFT JOIN hr_job j ON j.id = o.job_id LEFT JOIN hr_department d ON d.id = o.department_id LEFT JOIN app_user u ON u.id = o.recruiter_id
        WHERE ($1::uuid IS NULL OR o.id = $1) AND ($2::text IS NULL OR o.state = $2) ORDER BY (o.state = 'open') DESC, o.name`,
      [f.id ?? null, f.state ?? null],
    )).rows as OpeningRow[];
  });
}

// ---------------------------------------------------------------- applicants

const applicantInput = z.object({
  openingId: uuid("Choose the position."),
  name: z.string().trim().min(1, "Enter the applicant's name.").max(160),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address."), z.null()]).transform((v) => v || null).optional(),
  phone: text(40), source: text(80), notes: text(8000),
  priority: z.number().int().min(0).max(3).optional(),
  expectedSalary: z.union([decimal({ int: 12, frac: 2, message: "Enter a salary like 50000." }), z.literal(""), z.null()]).transform((v) => v || null).optional(),
});
export type ApplicantInput = z.input<typeof applicantInput>;

const applicantCols = (d: Partial<z.output<typeof applicantInput>>) => {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("opening_id", d.openingId); set("name", d.name); set("email", d.email); set("phone", d.phone); set("source", d.source); set("notes", d.notes); set("priority", d.priority); set("expected_salary", d.expectedSalary);
  return c;
};

export async function createApplicant(ctx: Ctx, raw: ApplicantInput): Promise<Applicant> {
  const d = check(applicantInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const o = (await tx.query("SELECT state FROM rec_opening WHERE id = $1", [d.openingId])).rows[0];
    if (!o) throw new UserError("That position doesn't exist.");
    if (o.state !== "open") throw new UserError("That position is closed.");
    const first = (await tx.query("SELECT id FROM rec_stage WHERE NOT is_hired ORDER BY seq, name LIMIT 1")).rows[0];
    if (!first) throw new UserError("Add a stage first.");
    return insertRow<Applicant>(tx, ctx, catalogue, APPLICANT, { ...applicantCols(d), stage_id: first.id, number: await nextNumber(tx, ctx.tenantId, "recruitment.applicant", "APP"), created_by: ctx.userId });
  }).catch(friendly);
}

export async function updateApplicant(ctx: Ctx, id: string, raw: Partial<ApplicantInput>): Promise<Applicant> {
  const d = check(applicantInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Applicant>(tx, ctx, catalogue, APPLICANT, id);
    if (cur.state === "hired") throw new UserError("This person has been hired. Change them under People.");
    return updateRow<Applicant>(tx, ctx, catalogue, APPLICANT, id, applicantCols(d));
  }).catch(friendly);
}

export async function moveApplicant(ctx: Ctx, id: string, stageId: string): Promise<Applicant> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Applicant>(tx, ctx, catalogue, APPLICANT, id);
    if (cur.state !== "active") throw new UserError("Only an applicant still in the running can be moved.");
    const st = (await tx.query("SELECT is_hired FROM rec_stage WHERE id = $1", [stageId])).rows[0];
    if (!st) throw new UserError("That stage doesn't exist.");
    if (st.is_hired) throw new UserError("Use the Hire button: it also creates the employee record.");
    return updateRow<Applicant>(tx, ctx, catalogue, APPLICANT, id, { stage_id: stageId });
  });
}

export async function refuseApplicant(ctx: Ctx, id: string, reason: string): Promise<Applicant> {
  const why = reason.trim();
  if (!why) throw new UserError("Say why the applicant is refused.");
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Applicant>(tx, ctx, catalogue, APPLICANT, id);
    if (cur.state !== "active") throw new UserError("Only an applicant still in the running can be refused.");
    const row = await updateRow<Applicant>(tx, ctx, catalogue, APPLICANT, id, { state: "refused", refuse_reason: why.slice(0, 300), decided_at: new Date().toISOString() });
    await addNote(ctx, catalogue, { entity: APPLICANT, recordId: id, body: `Refused: ${why}` }).catch(() => undefined);
    return row;
  });
}

export async function reopenApplicant(ctx: Ctx, id: string): Promise<Applicant> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Applicant>(tx, ctx, catalogue, APPLICANT, id);
    if (cur.state !== "refused") throw new UserError("Only a refused applicant can be brought back.");
    return updateRow<Applicant>(tx, ctx, catalogue, APPLICANT, id, { state: "active", refuse_reason: null, decided_at: null });
  });
}

/**
 * Hire: one transaction creates the employee (job and department from the opening, email and phone from the applicant), marks the applicant hired
 * and, when every position is filled, closes the opening. Needs the hire action and the right to add employees.
 */
export async function hireApplicant(ctx: Ctx, id: string, input: { hireDate?: string } = {}): Promise<{ applicant: Applicant; employeeId: string }> {
  const hireDate = input.hireDate ? check(isoDate, input.hireDate, UserError) : new Date().toISOString().slice(0, 10);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, APPLICANT, "hire", null);
    const a = await getRow<Applicant>(tx, ctx, catalogue, APPLICANT, id);
    if (a.state !== "active") throw new UserError(a.state === "hired" ? "This person is already hired." : "Bring the applicant back before hiring.");
    const o = (await tx.query("SELECT name, job_id, department_id FROM rec_opening WHERE id = $1", [a.opening_id])).rows[0];
    const hiredStage = (await tx.query("SELECT id FROM rec_stage WHERE is_hired ORDER BY seq LIMIT 1")).rows[0];
    if (!hiredStage) throw new UserError("Mark one stage as the hired stage first.");
    const emp = await createEmployeeTx(tx, ctx, { name: a.name, jobId: o.job_id, departmentId: o.department_id, workEmail: a.email, workPhone: a.phone ?? undefined, hireDate });
    const row = await updateRow<Applicant>(tx, ctx, catalogue, APPLICANT, id, { state: "hired", stage_id: hiredStage.id, employee_id: emp.id, decided_at: new Date().toISOString() });
    await tx.query(
      "UPDATE rec_opening SET state = 'closed', updated_at = now() WHERE id = $1 AND state = 'open' AND positions <= (SELECT count(*) FROM rec_applicant WHERE opening_id = $1 AND state = 'hired')",
      [a.opening_id],
    );
    await emit(tx, ctx, "recruitment.applicant.hired", { applicantId: id, employeeId: emp.id, opening: o.name });
    return { applicant: row, employeeId: emp.id };
  }).catch(friendly);
}

export async function deleteApplicant(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Applicant>(tx, ctx, catalogue, APPLICANT, id);
    if (cur.state === "hired") throw new UserError("A hired applicant can't be deleted.");
    await deleteRow(tx, ctx, catalogue, APPLICANT, id);
  });
}

export interface ApplicantFilter { id?: string; q?: string; openingId?: string; stageId?: string; states?: Applicant["state"][]; page?: number; pageSize?: number }

export async function listApplicants(ctx: Ctx, f: ApplicantFilter = {}): Promise<{ rows: ApplicantRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, APPLICANT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, APPLICANT, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`a.id = $${params.push(f.id)}`);
    if (f.openingId) w.push(`a.opening_id = $${params.push(f.openingId)}`);
    if (f.stageId) w.push(`a.stage_id = $${params.push(f.stageId)}`);
    if (f.states?.length) w.push(`a.state = ANY($${params.push(f.states)}::text[])`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(a.name ILIKE ${q} OR a.number ILIKE ${q} OR a.email ILIKE ${q} OR o.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 500);
    const src = `(SELECT * FROM rec_applicant WHERE ${scope.sql}) a JOIN rec_opening o ON o.id = a.opening_id JOIN rec_stage s ON s.id = a.stage_id LEFT JOIN app_user u ON u.id = o.recruiter_id`;
    const rows = await tx.query(
      `SELECT a.id, a.number, a.opening_id, a.stage_id, a.name, a.email, a.phone, a.source, a.priority, a.expected_salary::text, a.notes, a.state, a.refuse_reason, a.employee_id, a.applied_on::text, a.decided_at::text, a.created_at::text, a.updated_at::text,
              o.name AS opening_name, s.name AS stage_name, u.name AS recruiter_name
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY a.priority DESC, a.applied_on DESC, a.number DESC LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as ApplicantRow[], total: total.rows[0].n };
  });
}

export async function getApplicant(ctx: Ctx, id: string): Promise<ApplicantRow> {
  const r = (await listApplicants(ctx, { id, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That applicant doesn't exist.");
  return r;
}

export interface RecruitmentStats { openOpenings: number; active: number; hiredLast30: number; refusedLast30: number; avgDaysToHire: string | null; unfilled: number }

/** Where hiring stands: open positions still to fill, who is in the running, and how long hires took over the last 30 days. */
export async function recruitmentStats(ctx: Ctx): Promise<RecruitmentStats> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, APPLICANT, "read");
    const r = await tx.query(
      `SELECT (SELECT count(*)::int FROM rec_opening WHERE state = 'open') AS open_n,
              (SELECT count(*)::int FROM rec_applicant WHERE state = 'active') AS active_n,
              (SELECT count(*)::int FROM rec_applicant WHERE state = 'hired' AND decided_at > now() - interval '30 days') AS hired_n,
              (SELECT count(*)::int FROM rec_applicant WHERE state = 'refused' AND decided_at > now() - interval '30 days') AS refused_n,
              (SELECT round(avg(decided_at::date - applied_on), 1)::text FROM rec_applicant WHERE state = 'hired' AND decided_at > now() - interval '30 days') AS days,
              (SELECT COALESCE(sum(GREATEST(o.positions - (SELECT count(*) FROM rec_applicant a WHERE a.opening_id = o.id AND a.state = 'hired'), 0)), 0)::int FROM rec_opening o WHERE o.state = 'open') AS unfilled`,
    );
    const x = r.rows[0];
    return { openOpenings: x.open_n, active: x.active_n, hiredLast30: x.hired_n, refusedLast30: x.refused_n, avgDaysToHire: x.days, unfilled: x.unfilled };
  });
}

export async function listRecruiters(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, OPENING, "read");
    return (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows;
  });
}
