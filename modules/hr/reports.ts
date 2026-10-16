import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

export type HeadcountBy = "department" | "job" | "manager" | "year";
export interface HeadcountRow { key: string; label: string; active: number; left: number }

/** People counted by department, job, manager or hiring year (the Headcount report). */
export async function headcountReport(ctx: Ctx, by: HeadcountBy): Promise<HeadcountRow[]> {
  const expr = { department: "COALESCE(d.name, '-')", job: "COALESCE(j.name, '-')", manager: "COALESCE(m.name, '-')", year: "COALESCE(to_char(e.hire_date, 'YYYY'), '-')" }[by];
  if (!expr) throw new UserError("Cannot group by that.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "hr.employee", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "hr.employee", "read");
    const { rows } = await tx.query(
      `SELECT ${expr} AS key, ${expr} AS label, count(*) FILTER (WHERE e.state = 'active')::int AS active, count(*) FILTER (WHERE e.state = 'left')::int AS left
         FROM (SELECT * FROM hr_employee WHERE ${scope.sql}) e LEFT JOIN hr_department d ON d.id = e.department_id LEFT JOIN hr_job j ON j.id = e.job_id LEFT JOIN hr_employee m ON m.id = e.manager_id
        GROUP BY 1 ORDER BY count(*) FILTER (WHERE e.state = 'active') DESC, 1`,
      scope.params,
    );
    return rows as HeadcountRow[];
  });
}

export type LeaveReportBy = "employee" | "type" | "month";
export interface LeaveReportRow { key: string; label: string; approved: string; requested: string; refused: string }

/** Days of time off by employee, type or month for one year (the Time Off reports). Approved, still waiting, and refused. */
export async function leaveReport(ctx: Ctx, f: { by: LeaveReportBy; year?: number }): Promise<LeaveReportRow[]> {
  const expr = { employee: "e.name", type: "ty.name", month: "to_char(l.date_from, 'YYYY-MM')" }[f.by];
  if (!expr) throw new UserError("Cannot group by that.");
  const year = f.year ?? new Date().getFullYear();
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "hr.leave", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "hr.leave", "read");
    const params: unknown[] = [...scope.params];
    const { rows } = await tx.query(
      `SELECT ${expr} AS key, ${expr} AS label,
              COALESCE(sum(l.days) FILTER (WHERE l.state = 'approved'), 0)::numeric(10,2)::text AS approved,
              COALESCE(sum(l.days) FILTER (WHERE l.state = 'requested'), 0)::numeric(10,2)::text AS requested,
              COALESCE(sum(l.days) FILTER (WHERE l.state = 'refused'), 0)::numeric(10,2)::text AS refused
         FROM (SELECT * FROM hr_leave WHERE ${scope.sql}) l JOIN hr_employee e ON e.id = l.employee_id JOIN hr_leave_type ty ON ty.id = l.type_id
        WHERE l.state <> 'cancelled' AND extract(year FROM l.date_from) = $${params.push(year)}
        GROUP BY 1 ORDER BY ${f.by === "month" ? "1" : "sum(l.days) FILTER (WHERE l.state = 'approved') DESC NULLS LAST, 1"}`,
      params,
    );
    return rows as LeaveReportRow[];
  });
}

export interface AttendanceReportRow { key: string; label: string; days: number; hours: string; overtime: string }

/** Hours worked per employee over the last `days` days, from closed check-ins, with hours above the company's daily work hours as overtime. */
export async function attendanceReport(ctx: Ctx, f: { days?: number } = {}): Promise<AttendanceReportRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "hr.attendance", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "hr.attendance", "read");
    const params: unknown[] = [...scope.params, f.days ?? 30];
    const { rows } = await tx.query(
      `WITH a AS (
         SELECT a.employee_id, a.check_in::date AS d, sum(extract(epoch FROM (a.check_out - a.check_in)) / 3600) AS h
           FROM (SELECT * FROM hr_attendance WHERE ${scope.sql}) a
          WHERE a.check_out IS NOT NULL AND a.check_in > now() - make_interval(days => $${params.length}::int)
          GROUP BY 1, 2)
       SELECT e.id::text AS key, e.name AS label, count(*)::int AS days, round(sum(a.h)::numeric, 2)::text AS hours,
              round(sum(greatest(a.h - COALESCE((SELECT work_hours FROM hr_setting LIMIT 1), 8), 0))::numeric, 2)::text AS overtime
         FROM a JOIN hr_employee e ON e.id = a.employee_id GROUP BY e.id, e.name ORDER BY sum(a.h) DESC`,
      params,
    );
    return rows as AttendanceReportRow[];
  });
}
