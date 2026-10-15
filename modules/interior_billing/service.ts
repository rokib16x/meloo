import { withTenant } from "@/platform/db/tx";
import { getRow } from "@/platform/data/crud";
import { UserError } from "@/platform/errors";
import { assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { residualTx, saveInvoiceTx, type Invoice } from "../billing/service";
import { settingsTx } from "../accounting/service";
import type { Project } from "../interior/service";

/** Bill an installment that is due: one draft invoice for the project's client, carrying the project's tag, at the quotation's tax rate. */
export async function invoiceInstallment(ctx: Ctx, installmentId: string): Promise<Invoice> {
  return withTenant(ctx.tenantId, async (tx) => {
    const i = (
      await tx.query(
        `SELECT i.id, i.project_id, i.label, i.amount::text AS amount, i.status, q.tax_rate::text AS tax_rate,
                (i.status = 'planned' AND (i.trigger = 'acceptance' OR (i.trigger = 'phase_done' AND f.status = 'done') OR (i.trigger = 'date' AND i.due_on <= current_date) OR (i.trigger = 'handover' AND p.status IN ('handover', 'closed')))) AS due
           FROM int_installment i JOIN int_project p ON p.id = i.project_id JOIN int_quote q ON q.id = i.quote_id LEFT JOIN int_phase f ON f.id = i.phase_id WHERE i.id = $1`,
        [installmentId],
      )
    ).rows[0];
    if (!i) throw new UserError("That installment doesn't exist.");
    const p = await getRow<Project>(tx, ctx, catalogue, "interior.project", i.project_id);
    await assertCanActAt(tx, ctx, catalogue, "interior.project", "manage", p.outlet_id);
    if (i.status === "invoiced") throw new UserError("That installment was already invoiced.");
    if (i.status === "cancelled") throw new UserError("That installment was cancelled.");
    if (!i.due) throw new UserError("That installment isn't due yet.");
    const s = await settingsTx(tx);
    const dim = (await tx.query("SELECT dimension_id FROM analytic_value WHERE id = $1", [p.tag_value_id])).rows[0].dimension_id as string;
    const inv = await saveInvoiceTx(tx, ctx, {
      kind: "out_invoice", outletId: p.outlet_id, partyId: p.client_id, invoiceDate: new Date().toISOString().slice(0, 10), termsDays: 15, ref: p.number,
      tags: { [dim]: p.tag_value_id }, sourceType: "int_installment", sourceId: i.id,
      lines: [{ description: `${p.number} ${p.name}: ${i.label}`, qty: "1", unitPrice: i.amount, taxRate: i.tax_rate, accountId: s.project_income }],
    });
    await tx.query("UPDATE int_installment SET status = 'invoiced', invoice_id = $2 WHERE id = $1", [installmentId, inv.id]);
    return inv;
  });
}

export interface Collection { installment_id: string; seq: number; label: string; amount: string; status: string; invoice_id: string | null; invoice_number: string | null; invoice_status: string | null; residual: string | null; paid: boolean }

/** Per installment: was it invoiced, was the invoice posted, and how much of it is still unpaid. */
export async function collections(ctx: Ctx, projectId: string): Promise<Collection[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<Project>(tx, ctx, catalogue, "interior.project", projectId);
    const rows = (await tx.query("SELECT i.id AS installment_id, i.seq, i.label, i.amount::text AS amount, i.status, i.invoice_id, v.number AS invoice_number, v.status AS invoice_status FROM int_installment i LEFT JOIN invoice v ON v.id = i.invoice_id WHERE i.project_id = $1 ORDER BY i.seq", [projectId])).rows;
    const out: Collection[] = [];
    for (const r of rows) {
      const residual = r.invoice_id && r.invoice_status === "posted" ? await residualTx(tx, r.invoice_id) : null;
      out.push({ ...r, residual, paid: residual !== null && Number(residual) === 0 });
    }
    return out;
  });
}
