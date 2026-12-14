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
const REASON = "recruitment.refuse_reason";

export interface Stage { id: string; name: string; seq: number; is_hired: boolean; color: string | null }
export interface Opening {
  id: string; name: string; job_id: string | null; department_id: string | null; recruiter_id: string | null; positions: number; description: string | null; state: "open" | "closed"; created_at: string; updated_at: string;
  is_published: boolean; tags: string[]; salary_min: string | null; salary_max: string | null;
}
export interface OpeningRow extends Opening {
  job_name: string | null; department_name: string | null; recruiter_name: string | null; active: number; hired: number; refused: number;
  /** In the running and still in the first stage: not looked at yet. */ new_count: number;
  /** Positions still to fill. */ to_recruit: number;
  /** One of the reader's favourite positions. */ favorite: boolean;
}
export interface Applicant {
  id: string; number: string; opening_id: string; stage_id: string; name: string; email: string | null; phone: string | null; source: string | null; priority: number; expected_salary: string | null; notes: string | null;
  state: "active" | "hired" | "refused"; refuse_reason: string | null; employee_id: string | null; applied_on: string; decided_at: string | null; created_at: string; updated_at: string;
  /** The card's dot: in progress, ready for the next stage, waiting, blocked. */
  kanban_state: KanbanState; recruiter_id: string | null; tags: string[]; linkedin: string | null; availability: string | null; proposed_salary: string | null; degree: string | null;
  stage_since: string; refuse_reason_id: string | null;
}
export type KanbanState = "normal" | "done" | "waiting" | "blocked";
export interface ApplicantRow extends Applicant { opening_name: string; stage_name: string; recruiter_name: string | null; department_name: string | null; days_in_stage: number; refuse_reason_name: string | null }
export interface RefuseReason { id: string; name: string; seq: number; is_active: boolean }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That name is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by applicants or openings.");
  throw err;
};
const optId = z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional();
const text = (max: number) => z.string().trim().max(max).optional().transform((v) => (v === undefined ? undefined : v || null));
/** Tags from a list or a comma-separated text: trimmed, no empties, no repeats, at most 12 of 40 characters each. */
const tagList = z.union([z.array(z.string()), z.string()]).optional().transform((v) => {
  if (v === undefined) return undefined;
  const list = (Array.isArray(v) ? v : v.split(",")).map((x) => x.trim().slice(0, 40)).filter(Boolean);
  return [...new Set(list)].slice(0, 12);
});
const money = z.union([decimal({ int: 12, frac: 2, message: "Enter a salary like 50000." }), z.literal(""), z.null()]).optional().transform((v) => (v === undefined ? undefined : v || null));
const like = (v: string) => `%${v.trim().replace(/[\\%_]/g, "\\$&")}%`;

// ---------------------------------------------------------------- stages

export const listStages = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, STAGE, "read");
    return (await tx.query("SELECT id, name, seq, is_hired, color FROM rec_stage ORDER BY seq, name")).rows as Stage[];
  });

export async function saveStage(ctx: Ctx, input: { id?: string; name: string; seq?: number; isHired?: boolean; color?: string | null }): Promise<Stage> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a stage name.").max(60), seq: z.number().int().min(0).max(10000).optional(), isHired: z.boolean().optional(), color: z.preprocess((v) => (v === "" ? null : v), z.enum(["primary", "info", "ok", "warn", "bad", "accent", "neutral"]).nullable()).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.seq !== undefined) vals.seq = d.seq;
    if (d.isHired !== undefined) vals.is_hired = d.isHired;
    if (d.color !== undefined) vals.color = d.color;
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
  isPublished: z.boolean().optional(), tags: tagList, salaryMin: money, salaryMax: money,
});
export type OpeningInput = z.input<typeof openingInput>;

const openingCols = (d: Partial<z.output<typeof openingInput>>) => {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("name", d.name); set("job_id", d.jobId); set("department_id", d.departmentId); set("recruiter_id", d.recruiterId); set("positions", d.positions); set("description", d.description);
  set("is_published", d.isPublished); set("tags", d.tags); set("salary_min", d.salaryMin); set("salary_max", d.salaryMax);
  return c;
};

const rangeCheck = (d: { salaryMin?: string | null; salaryMax?: string | null }) => {
  if (d.salaryMin && d.salaryMax && Number(d.salaryMax) < Number(d.salaryMin)) throw new UserError("The highest salary can't be below the lowest.");
};

export async function createOpening(ctx: Ctx, raw: OpeningInput): Promise<Opening> {
  const d = check(openingInput, raw, UserError);
  rangeCheck(d);
  return withTenant(ctx.tenantId, (tx) => insertRow<Opening>(tx, ctx, catalogue, OPENING, { ...openingCols(d), created_by: ctx.userId })).catch(friendly);
}
export async function updateOpening(ctx: Ctx, id: string, raw: Partial<OpeningInput>): Promise<Opening> {
  const d = check(openingInput.partial(), raw, UserError);
  rangeCheck(d);
  return withTenant(ctx.tenantId, (tx) => updateRow<Opening>(tx, ctx, catalogue, OPENING, id, openingCols(d))).catch((e) => {
    if (pgCode(e) === "23514") throw new UserError("The highest salary can't be below the lowest.");
    return friendly(e);
  });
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

export interface OpeningFilter {
  id?: string; state?: "open" | "closed";
  /** Positions this person recruits for. */ mine?: boolean;
  /** This person's favourites. */ favorites?: boolean;
  published?: boolean;
  /** Field search terms (any of each list). */ names?: string[]; departments?: string[];
}

/** Job positions with their counts (new, in progress, hired, still to fill); the reader's favourites first. Counts follow what the reader may read. */
export async function listOpenings(ctx: Ctx, f: OpeningFilter = {}): Promise<OpeningRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, OPENING, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, APPLICANT, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`o.id = $${params.push(f.id)}`);
    if (f.state) w.push(`o.state = $${params.push(f.state)}`);
    if (f.mine) w.push(`o.recruiter_id = $${params.push(ctx.userId)}`);
    if (f.published !== undefined) w.push(`o.is_published = $${params.push(f.published)}`);
    const me = `$${params.push(ctx.userId)}`;
    if (f.favorites) w.push(`EXISTS (SELECT 1 FROM rec_favorite fv WHERE fv.opening_id = o.id AND fv.user_id = ${me})`);
    const any = (vals: string[] | undefined, col: string) => { if (vals?.length) w.push(`(${vals.map((v) => `${col} ILIKE $${params.push(like(v))}`).join(" OR ")})`); };
    any(f.names, "o.name"); any(f.departments, "d.name");
    const first = "(SELECT id FROM rec_stage WHERE NOT is_hired ORDER BY seq, name LIMIT 1)";
    return (await tx.query(
      `WITH a AS (SELECT * FROM rec_applicant WHERE ${scope.sql})
       SELECT o.id, o.name, o.job_id, o.department_id, o.recruiter_id, o.positions, o.description, o.state, o.created_at::text, o.updated_at::text,
              o.is_published, o.tags, o.salary_min::text, o.salary_max::text,
              j.name AS job_name, d.name AS department_name, u.name AS recruiter_name,
              (SELECT count(*)::int FROM a WHERE a.opening_id = o.id AND a.state = 'active') AS active,
              (SELECT count(*)::int FROM a WHERE a.opening_id = o.id AND a.state = 'active' AND a.stage_id = ${first}) AS new_count,
              (SELECT count(*)::int FROM rec_applicant h WHERE h.opening_id = o.id AND h.state = 'hired') AS hired,
              (SELECT count(*)::int FROM a WHERE a.opening_id = o.id AND a.state = 'refused') AS refused,
              GREATEST(o.positions - (SELECT count(*)::int FROM rec_applicant h WHERE h.opening_id = o.id AND h.state = 'hired'), 0) AS to_recruit,
              EXISTS (SELECT 1 FROM rec_favorite fv WHERE fv.opening_id = o.id AND fv.user_id = ${me}) AS favorite
         FROM rec_opening o LEFT JOIN hr_job j ON j.id = o.job_id LEFT JOIN hr_department d ON d.id = o.department_id LEFT JOIN app_user u ON u.id = o.recruiter_id
        WHERE ${w.join(" AND ")}
        ORDER BY (o.state = 'open') DESC, favorite DESC, o.name`,
      params,
    )).rows as OpeningRow[];
  });
}

/** Star or unstar a position for the reader. Returns whether it is now a favourite. */
export async function toggleFavorite(ctx: Ctx, openingId: string): Promise<boolean> {
  check(uuid("Choose the position."), openingId, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, OPENING, "read");
    if (!(await tx.query("SELECT 1 FROM rec_opening WHERE id = $1", [openingId])).rowCount) throw new UserError("That position doesn't exist.");
    const gone = await tx.query("DELETE FROM rec_favorite WHERE user_id = $1 AND opening_id = $2", [ctx.userId, openingId]);
    if (gone.rowCount) return false;
    await tx.query("INSERT INTO rec_favorite (tenant_id, user_id, opening_id) VALUES ($1,$2,$3)", [ctx.tenantId, ctx.userId, openingId]);
    return true;
  });
}

// ---------------------------------------------------------------- refuse reasons

export const listRefuseReasons = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, REASON, "read");
    return (await tx.query("SELECT id, name, seq, is_active FROM rec_refuse_reason WHERE ($1::boolean OR is_active) ORDER BY seq, name", [includeInactive])).rows as RefuseReason[];
  });

export async function saveRefuseReason(ctx: Ctx, input: { id?: string; name: string; seq?: number; isActive?: boolean }): Promise<RefuseReason> {
  const d = check(z.object({ id: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(80), seq: z.number().int().min(0).max(10000).optional(), isActive: z.boolean().optional() }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => {
    const vals: Record<string, unknown> = { name: d.name };
    if (d.seq !== undefined) vals.seq = d.seq;
    if (d.isActive !== undefined) vals.is_active = d.isActive;
    return d.id ? updateRow<RefuseReason>(tx, ctx, catalogue, REASON, d.id, vals) : insertRow<RefuseReason>(tx, ctx, catalogue, REASON, vals);
  }).catch(friendly);
}

export const deleteRefuseReason = (ctx: Ctx, id: string) =>
  withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, REASON, id)).catch((e) => {
    if (pgCode(e) === "23503") throw new UserError("Applicants were refused for this reason. Switch it off instead.");
    return friendly(e);
  });

// ---------------------------------------------------------------- applicants

const applicantInput = z.object({
  openingId: uuid("Choose the position."),
  name: z.string().trim().min(1, "Enter the applicant's name.").max(160),
  email: z.union([z.literal(""), z.string().trim().email("Enter a valid email address."), z.null()]).transform((v) => v || null).optional(),
  phone: text(40), source: text(80), notes: text(8000),
  priority: z.number().int().min(0).max(3).optional(),
  expectedSalary: z.union([decimal({ int: 12, frac: 2, message: "Enter a salary like 50000." }), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  proposedSalary: money, recruiterId: optId, tags: tagList, linkedin: text(300), degree: text(80),
  availability: z.union([isoDate, z.literal(""), z.null()]).optional().transform((v) => (v === undefined ? undefined : v || null)),
  kanbanState: z.enum(["normal", "done", "waiting", "blocked"]).optional(),
});
export type ApplicantInput = z.input<typeof applicantInput>;

const applicantCols = (d: Partial<z.output<typeof applicantInput>>) => {
  const c: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => { if (v !== undefined) c[k] = v; };
  set("opening_id", d.openingId); set("name", d.name); set("email", d.email); set("phone", d.phone); set("source", d.source); set("notes", d.notes); set("priority", d.priority); set("expected_salary", d.expectedSalary);
  set("proposed_salary", d.proposedSalary); set("recruiter_id", d.recruiterId); set("tags", d.tags); set("linkedin", d.linkedin); set("degree", d.degree); set("availability", d.availability); set("kanban_state", d.kanbanState);
  return c;
};

export async function createApplicant(ctx: Ctx, raw: ApplicantInput): Promise<Applicant> {
  const d = check(applicantInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const o = (await tx.query("SELECT state, recruiter_id FROM rec_opening WHERE id = $1", [d.openingId])).rows[0];
    if (!o) throw new UserError("That position doesn't exist.");
    if (o.state !== "open") throw new UserError("That position is closed.");
    const first = (await tx.query("SELECT id FROM rec_stage WHERE NOT is_hired ORDER BY seq, name LIMIT 1")).rows[0];
    if (!first) throw new UserError("Add a stage first.");
    // The applicant follows the position's recruiter unless one is named.
    return insertRow<Applicant>(tx, ctx, catalogue, APPLICANT, { ...applicantCols(d), recruiter_id: d.recruiterId || o.recruiter_id, stage_id: first.id, number: await nextNumber(tx, ctx.tenantId, "recruitment.applicant", "APP"), created_by: ctx.userId });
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
    if (stageId === cur.stage_id) return cur;
    // A new stage starts the clock again and clears the dot (ready / blocked was about the stage before).
    return updateRow<Applicant>(tx, ctx, catalogue, APPLICANT, id, { stage_id: stageId, stage_since: new Date().toISOString(), kanban_state: "normal" });
  });
}

/** Set the card's dot: in progress, ready for the next stage, waiting, or blocked. */
export async function setKanbanState(ctx: Ctx, id: string, state: KanbanState): Promise<Applicant> {
  const k = check(z.enum(["normal", "done", "waiting", "blocked"]), state, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Applicant>(tx, ctx, catalogue, APPLICANT, id);
    if (cur.state !== "active") throw new UserError("Only an applicant still in the running has a state.");
    return updateRow<Applicant>(tx, ctx, catalogue, APPLICANT, id, { kanban_state: k });
  });
}

/** Refuse with a reason from the list, a note, or both (at least one). The text kept on the applicant reads "Reason: note". */
export async function refuseApplicant(ctx: Ctx, id: string, reason: string, opts: { reasonId?: string } = {}): Promise<Applicant> {
  const note = reason.trim();
  const reasonId = opts.reasonId ? check(uuid("Choose a reason."), opts.reasonId, UserError) : null;
  if (!note && !reasonId) throw new UserError("Say why the applicant is refused.");
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Applicant>(tx, ctx, catalogue, APPLICANT, id);
    if (cur.state !== "active") throw new UserError("Only an applicant still in the running can be refused.");
    const picked = reasonId ? ((await tx.query("SELECT name FROM rec_refuse_reason WHERE id = $1 AND is_active", [reasonId])).rows[0]?.name as string | undefined) : undefined;
    if (reasonId && !picked) throw new UserError("That reason isn't available.");
    const why = picked && note ? `${picked}: ${note}` : (picked ?? note);
    const row = await updateRow<Applicant>(tx, ctx, catalogue, APPLICANT, id, { state: "refused", refuse_reason: why.slice(0, 300), refuse_reason_id: reasonId, decided_at: new Date().toISOString() });
    await addNote(ctx, catalogue, { entity: APPLICANT, recordId: id, body: `Refused: ${why}` }).catch(() => undefined);
    return row;
  });
}

export async function reopenApplicant(ctx: Ctx, id: string): Promise<Applicant> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Applicant>(tx, ctx, catalogue, APPLICANT, id);
    if (cur.state !== "refused") throw new UserError("Only a refused applicant can be brought back.");
    return updateRow<Applicant>(tx, ctx, catalogue, APPLICANT, id, { state: "active", refuse_reason: null, refuse_reason_id: null, decided_at: null });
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

export interface ApplicantFilter {
  id?: string; q?: string; openingId?: string; stageId?: string; states?: Applicant["state"][]; page?: number; pageSize?: number;
  /** Applicants this person recruits for. */ mine?: boolean;
  /** No recruiter yet. */ unassigned?: boolean;
  kanbanStates?: KanbanState[];
  /** Free to start now: no availability date, or one already passed. */ available?: boolean;
  refuseReasonIds?: string[];
  /** Field search terms (any of each list, ILIKE). */ names?: string[]; emails?: string[]; jobs?: string[]; departments?: string[]; recruiters?: string[]; stages?: string[]; tags?: string[];
}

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
    if (f.mine) w.push(`a.recruiter_id = $${params.push(ctx.userId)}`);
    if (f.unassigned) w.push("a.recruiter_id IS NULL");
    if (f.kanbanStates?.length) w.push(`a.kanban_state = ANY($${params.push(f.kanbanStates)}::text[])`);
    if (f.available) w.push("(a.availability IS NULL OR a.availability <= current_date)");
    if (f.refuseReasonIds?.length) w.push(`a.refuse_reason_id = ANY($${params.push(f.refuseReasonIds)}::uuid[])`);
    const any = (vals: string[] | undefined, sql: (p: string) => string) => { if (vals?.length) w.push(`(${vals.map((v) => sql(`$${params.push(like(v))}`)).join(" OR ")})`); };
    any(f.names, (p) => `(a.name ILIKE ${p} OR a.number ILIKE ${p})`); any(f.emails, (p) => `a.email ILIKE ${p}`); any(f.jobs, (p) => `o.name ILIKE ${p}`);
    any(f.departments, (p) => `d.name ILIKE ${p}`); any(f.recruiters, (p) => `u.name ILIKE ${p}`); any(f.stages, (p) => `s.name ILIKE ${p}`);
    any(f.tags, (p) => `EXISTS (SELECT 1 FROM unnest(a.tags) tg WHERE tg ILIKE ${p})`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(a.name ILIKE ${q} OR a.number ILIKE ${q} OR a.email ILIKE ${q} OR o.name ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 500);
    const src = `(SELECT * FROM rec_applicant WHERE ${scope.sql}) a JOIN rec_opening o ON o.id = a.opening_id JOIN rec_stage s ON s.id = a.stage_id LEFT JOIN app_user u ON u.id = a.recruiter_id
      LEFT JOIN hr_department d ON d.id = o.department_id LEFT JOIN rec_refuse_reason rr ON rr.id = a.refuse_reason_id`;
    const rows = await tx.query(
      `SELECT a.id, a.number, a.opening_id, a.stage_id, a.name, a.email, a.phone, a.source, a.priority, a.expected_salary::text, a.notes, a.state, a.refuse_reason, a.employee_id, a.applied_on::text, a.decided_at::text, a.created_at::text, a.updated_at::text,
              o.name AS opening_name, s.name AS stage_name, u.name AS recruiter_name, d.name AS department_name, rr.name AS refuse_reason_name,
              a.kanban_state, a.recruiter_id, a.tags, a.linkedin, a.availability::text, a.proposed_salary::text, a.degree, a.stage_since::text, a.refuse_reason_id,
              (current_date - a.stage_since::date)::int AS days_in_stage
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
