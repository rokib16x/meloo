import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check, isoDate, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const SKILL = "hr.skill";
const RESUME = "hr.resume";
const EMP = "hr.employee";

export interface Skill { id: string; name: string; is_active: boolean; people: number }
export interface EmployeeSkill { skill_id: string; name: string; level: number }
export interface ResumeLine { id: string; kind: "experience" | "education" | "certificate"; title: string; organisation: string | null; date_from: string | null; date_to: string | null; description: string | null }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("There is already a skill with that name.");
  throw err;
};

export async function listSkills(ctx: Ctx, includeInactive = false): Promise<Skill[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SKILL, "read");
    return (await tx.query("SELECT s.id, s.name, s.is_active, (SELECT count(*)::int FROM hr_employee_skill x WHERE x.skill_id = s.id) AS people FROM hr_skill s WHERE ($1::boolean OR s.is_active) ORDER BY s.name", [includeInactive])).rows as Skill[];
  });
}

export async function saveSkill(ctx: Ctx, input: { id?: string; name: string; isActive?: boolean }): Promise<void> {
  const d = check(z.object({ id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)), name: z.string().trim().min(1, "Enter a name.").max(60), isActive: z.boolean().optional() }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SKILL, d.id ? "write" : "create");
    if (d.id) await tx.query("UPDATE hr_skill SET name = $2, is_active = COALESCE($3, is_active) WHERE id = $1", [d.id, d.name, d.isActive ?? null]);
    else await tx.query("INSERT INTO hr_skill (tenant_id, name) VALUES ($1,$2)", [ctx.tenantId, d.name]);
  }).catch(friendly);
}

export async function deleteSkill(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SKILL, "delete");
    if ((await tx.query("SELECT 1 FROM hr_employee_skill WHERE skill_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("Someone has this skill. Switch it off instead.");
    await tx.query("DELETE FROM hr_skill WHERE id = $1", [id]);
  });
}

export async function employeeSkills(ctx: Ctx, employeeId: string): Promise<EmployeeSkill[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EMP, "read");
    return (await tx.query("SELECT x.skill_id, s.name, x.level FROM hr_employee_skill x JOIN hr_skill s ON s.id = x.skill_id WHERE x.employee_id = $1 ORDER BY x.level DESC, s.name", [employeeId])).rows as EmployeeSkill[];
  });
}

/** Give a person a skill at a level from 1 to 5, or change the level. Level 0 takes the skill away. HR officers only. */
export async function setEmployeeSkill(ctx: Ctx, employeeId: string, skillId: string, level: number): Promise<void> {
  const d = check(z.object({ employeeId: uuid("Choose the person."), skillId: uuid("Choose a skill."), level: z.coerce.number().int().min(0, "Choose a level from 1 to 5.").max(5, "Choose a level from 1 to 5.") }), { employeeId, skillId, level }, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SKILL, "write");
    if (!(await tx.query("SELECT 1 FROM hr_employee WHERE id = $1", [d.employeeId])).rowCount) throw new UserError("That person isn't available.");
    if (d.level === 0) {
      await tx.query("DELETE FROM hr_employee_skill WHERE employee_id = $1 AND skill_id = $2", [d.employeeId, d.skillId]);
      return;
    }
    if (!(await tx.query("SELECT 1 FROM hr_skill WHERE id = $1 AND is_active", [d.skillId])).rowCount) throw new UserError("That skill isn't available.");
    await tx.query(
      "INSERT INTO hr_employee_skill (tenant_id, employee_id, skill_id, level) VALUES ($1,$2,$3,$4) ON CONFLICT (employee_id, skill_id) DO UPDATE SET level = $4",
      [ctx.tenantId, d.employeeId, d.skillId, d.level],
    );
  });
}

export interface SkillPerson { employee_id: string; name: string; job_name: string | null; level: number }

/** Who has a skill, best first, for the people still working here. */
export async function peopleWithSkill(ctx: Ctx, skillId: string): Promise<SkillPerson[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SKILL, "read");
    return (await tx.query(
      "SELECT e.id AS employee_id, e.name, j.name AS job_name, x.level FROM hr_employee_skill x JOIN hr_employee e ON e.id = x.employee_id AND e.state = 'active' LEFT JOIN hr_job j ON j.id = e.job_id WHERE x.skill_id = $1 ORDER BY x.level DESC, e.name",
      [skillId],
    )).rows as SkillPerson[];
  });
}

// ---------------------------------------------------------------- resume

const resumeInput = z.object({
  kind: z.enum(["experience", "education", "certificate"], { message: "Choose what kind of entry it is." }),
  title: z.string().trim().min(1, "Enter a title.").max(160),
  organisation: z.string().trim().max(160).optional().transform((v) => v || null),
  dateFrom: z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional(),
  dateTo: z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional(),
  description: z.string().trim().max(1000).optional().transform((v) => v || null),
});

export async function listResume(ctx: Ctx, employeeId: string): Promise<ResumeLine[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RESUME, "read");
    return (await tx.query("SELECT id, kind, title, organisation, date_from::text, date_to::text, description FROM hr_resume_line WHERE employee_id = $1 ORDER BY kind, date_from DESC NULLS LAST, title", [employeeId])).rows as ResumeLine[];
  });
}

export async function addResumeLine(ctx: Ctx, employeeId: string, raw: z.input<typeof resumeInput>): Promise<void> {
  const d = check(resumeInput, raw, UserError);
  if (d.dateFrom && d.dateTo && d.dateTo < d.dateFrom) throw new UserError("The end can't be before the start.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RESUME, "create");
    if (!(await tx.query("SELECT 1 FROM hr_employee WHERE id = $1", [employeeId])).rowCount) throw new UserError("That person isn't available.");
    await tx.query("INSERT INTO hr_resume_line (tenant_id, employee_id, kind, title, organisation, date_from, date_to, description) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [ctx.tenantId, employeeId, d.kind, d.title, d.organisation, d.dateFrom ?? null, d.dateTo ?? null, d.description]);
  });
}

export async function removeResumeLine(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RESUME, "delete");
    await tx.query("DELETE FROM hr_resume_line WHERE id = $1", [id]);
  });
}

export interface CertificateRow { id: string; employee_id: string; employee_name: string; department_name: string | null; title: string; organisation: string | null; date_from: string | null; date_to: string | null; status: "valid" | "expiring" | "expired" | "no_expiry" }

/** Every certificate in the company's resumes, with whether it is still valid. The resume line's end date is the expiry. */
export async function listCertificates(ctx: Ctx, f: { status?: CertificateRow["status"][]; q?: string } = {}): Promise<CertificateRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RESUME, "read");
    const params: unknown[] = [];
    const w = ["r.kind = 'certificate'", "e.state = 'active'"];
    if (f.q?.trim()) {
      const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(r.title ILIKE ${p} OR e.name ILIKE ${p} OR r.organisation ILIKE ${p})`);
    }
    const status = `CASE WHEN r.date_to IS NULL THEN 'no_expiry' WHEN r.date_to < current_date THEN 'expired' WHEN r.date_to < current_date + 60 THEN 'expiring' ELSE 'valid' END`;
    if (f.status?.length) w.push(`${status} = ANY($${params.push(f.status)}::text[])`);
    return (await tx.query(
      `SELECT r.id, r.employee_id, e.name AS employee_name, d.name AS department_name, r.title, r.organisation, r.date_from::text, r.date_to::text, ${status} AS status
         FROM hr_resume_line r JOIN hr_employee e ON e.id = r.employee_id LEFT JOIN hr_department d ON d.id = e.department_id
        WHERE ${w.join(" AND ")} ORDER BY r.date_to NULLS LAST, e.name LIMIT 500`, params)).rows as CertificateRow[];
  });
}
