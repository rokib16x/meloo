import { withTenant } from "@/platform/db/tx";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { saveInvoiceTx, type Invoice } from "../billing/service";
import { getRow } from "@/platform/data/crud";
import { rootOutletId } from "@/platform/org/outlets";
import type { Project } from "../projects/service";

/**
 * Draft an invoice for the billable hours of a project that were not billed yet, one line per task (hours at the project's hourly rate).
 * The hours are marked as billed on this invoice; deleting the draft or cancelling the invoice frees them again.
 */
export async function invoiceProjectTime(ctx: Ctx, projectId: string, opts: { through?: string; taxRate?: string; termsDays?: number } = {}): Promise<Invoice> {
  return withTenant(ctx.tenantId, async (tx) => {
    const project = await getRow<Project>(tx, ctx, catalogue, "projects.project", projectId);
    await assertCan(tx, ctx, catalogue, "projects.project", "write");
    if (!project.customer_id) throw new UserError("Choose a customer on the project first.");
    if (Number(project.hourly_rate) <= 0) throw new UserError("Set an hourly rate on the project first.");
    const through = opts.through ?? new Date().toISOString().slice(0, 10);
    const groups = (
      await tx.query(
        `SELECT l.task_id, COALESCE(t.title, 'General work') AS title, sum(l.hours)::numeric(12,2)::text AS hours, array_agg(l.id) AS ids
           FROM timesheet_line l LEFT JOIN project_task t ON t.id = l.task_id
          WHERE l.project_id = $1 AND l.billable AND l.invoice_id IS NULL AND l.work_date <= $2::date GROUP BY l.task_id, t.title ORDER BY title`,
        [projectId, through],
      )
    ).rows as { task_id: string | null; title: string; hours: string; ids: string[] }[];
    if (!groups.length) throw new UserError("There are no unbilled billable hours on this project.");
    const outlet = await rootOutletId(tx);
    const inv = await saveInvoiceTx(tx, ctx, {
      kind: "out_invoice", outletId: outlet, partyId: project.customer_id, invoiceDate: new Date().toISOString().slice(0, 10), termsDays: opts.termsDays ?? 0,
      ref: project.number, note: `Hours up to ${through}`, sourceType: "project_time", sourceId: projectId,
      lines: groups.map((g) => ({ description: `${project.name}: ${g.title} (hours)`, qty: g.hours, unitPrice: project.hourly_rate, taxRate: opts.taxRate ?? "0" })),
    });
    await tx.query("UPDATE timesheet_line SET invoice_id = $2 WHERE id = ANY($1::uuid[])", [groups.flatMap((g) => g.ids), inv.id]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'projects.invoice_time','projects.project',$3,$4)", [ctx.tenantId, ctx.userId, projectId, JSON.stringify({ invoiceId: inv.id, lines: groups.length })]);
    return inv;
  });
}
