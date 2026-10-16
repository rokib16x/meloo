import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

export type ApplicationBy = "opening" | "stage" | "month" | "source" | "refusal";
export interface ApplicationReportRow { key: string; label: string; applicants: number; active: number; hired: number; refused: number; hire_rate: string | null; avg_days_to_hire: string | null }

/**
 * Applicants added up by opening, stage, month applied, source or refusal reason (the Application, Source and Hiring Velocity reports).
 * `hire_rate` is hired over decided (hired plus refused); `avg_days_to_hire` is from application to hiring.
 */
export async function applicationReport(ctx: Ctx, f: { by: ApplicationBy; days?: number }): Promise<ApplicationReportRow[]> {
  const expr = { opening: "o.name", stage: "s.name", month: "to_char(a.applied_on, 'YYYY-MM')", source: "COALESCE(NULLIF(a.source, ''), '-')", refusal: "COALESCE(NULLIF(a.refuse_reason, ''), '-')" }[f.by];
  if (!expr) throw new UserError("Cannot group by that.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "recruitment.applicant", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "recruitment.applicant", "read");
    const params: unknown[] = [...scope.params];
    const w: string[] = [];
    if (f.days) w.push(`a.applied_on > current_date - $${params.push(f.days)}::int`);
    if (f.by === "refusal") w.push("a.state = 'refused'");
    const { rows } = await tx.query(
      `SELECT ${expr} AS key, ${expr} AS label, count(*)::int AS applicants,
              count(*) FILTER (WHERE a.state = 'active')::int AS active, count(*) FILTER (WHERE a.state = 'hired')::int AS hired, count(*) FILTER (WHERE a.state = 'refused')::int AS refused,
              round(100.0 * count(*) FILTER (WHERE a.state = 'hired') / NULLIF(count(*) FILTER (WHERE a.state <> 'active'), 0), 0)::text AS hire_rate,
              round(avg(a.decided_at::date - a.applied_on) FILTER (WHERE a.state = 'hired')::numeric, 1)::text AS avg_days_to_hire
         FROM (SELECT * FROM rec_applicant WHERE ${scope.sql}) a JOIN rec_opening o ON o.id = a.opening_id JOIN rec_stage s ON s.id = a.stage_id
        ${w.length ? "WHERE " + w.join(" AND ") : ""} GROUP BY 1 ORDER BY ${f.by === "month" ? "1 DESC" : "count(*) DESC, 1"}`,
      params,
    );
    return rows as ApplicationReportRow[];
  });
}
