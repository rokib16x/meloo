import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

export type PayslipBy = "month" | "employee" | "department" | "component";
export interface PayslipReportRow { key: string; label: string; kind: "earning" | "deduction" | null; slips: number; gross: string; deductions: string; net: string }

/**
 * Confirmed and paid payslips added up for one year by month, employee or department, or (by component) what each pay component came to.
 * Drafts are left out. A person with only their own payslips sees only their own totals.
 */
export async function payslipReport(ctx: Ctx, f: { by: PayslipBy; year?: number }): Promise<PayslipReportRow[]> {
  const year = f.year ?? new Date().getFullYear();
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "payroll.slip", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "payroll.slip", "read");
    const params: unknown[] = [...scope.params, year];
    const y = `$${params.length}`;
    const base = `FROM (SELECT * FROM pay_slip WHERE ${scope.sql}) s JOIN pay_run r ON r.id = s.run_id JOIN hr_employee e ON e.id = s.employee_id`;
    const where = `WHERE s.status <> 'draft' AND extract(year FROM r.month) = ${y}`;
    if (f.by === "component") {
      const { rows } = await tx.query(
        `SELECT l.name || ':' || l.kind AS key, l.name AS label, l.kind, count(DISTINCT s.id)::int AS slips,
                CASE WHEN l.kind = 'earning' THEN sum(l.amount) ELSE 0 END::numeric(20,2)::text AS gross,
                CASE WHEN l.kind = 'deduction' THEN sum(l.amount) ELSE 0 END::numeric(20,2)::text AS deductions, sum(l.amount)::numeric(20,2)::text AS net
           ${base} JOIN pay_slip_line l ON l.slip_id = s.id ${where} GROUP BY l.name, l.kind ORDER BY l.kind DESC, sum(l.amount) DESC`,
        params,
      );
      return rows as PayslipReportRow[];
    }
    const expr = { month: "to_char(r.month, 'YYYY-MM')", employee: "e.name", department: "COALESCE(d.name, '-')" }[f.by];
    if (!expr) throw new UserError("Cannot group by that.");
    const { rows } = await tx.query(
      `SELECT ${expr} AS key, ${expr} AS label, NULL::text AS kind, count(*)::int AS slips, sum(s.gross)::numeric(20,2)::text AS gross, sum(s.deductions)::numeric(20,2)::text AS deductions, sum(s.net)::numeric(20,2)::text AS net
         ${base} LEFT JOIN hr_department d ON d.id = e.department_id ${where} GROUP BY 1 ORDER BY ${f.by === "month" ? "1" : "sum(s.net) DESC, 1"}`,
      params,
    );
    return rows as PayslipReportRow[];
  });
}
