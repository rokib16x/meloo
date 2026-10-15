import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check, isoDate, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { saveInvoiceTx, type Invoice } from "../billing/service";
import { franchiseReport } from "../chain/service";

/**
 * Draft the invoice for a franchisee's royalty and marketing fees for a period: one line per outlet and fee, from net
 * till sales. It is a draft, so billing can review it before posting. A period is billed once per franchisee.
 */
export async function generateRoyaltyInvoice(ctx: Ctx, input: { franchiseeId: string; from: string; to: string }): Promise<Invoice> {
  const d = check(z.object({ franchiseeId: uuid("Choose the franchisee."), from: isoDate, to: isoDate }), input, UserError);
  if (d.from > d.to) throw new UserError("The period can't end before it starts.");
  const report = await franchiseReport(ctx, { from: d.from, to: d.to, ownership: "franchise" });
  const mine = report.rows.filter((r) => r.franchisee_id === d.franchiseeId);
  if (!mine.length) throw new UserError("That franchisee has no franchised outlets.");
  const lines: { description: string; qty: string; unitPrice: string; taxRate: string }[] = [];
  for (const r of mine) {
    const sales = `net sales ${r.net_sales} at ${r.outlet_name}, ${d.from} to ${d.to}`;
    if (Number(r.royalty) > 0) lines.push({ description: `Royalty ${Number(r.royalty_pct)}% on ${sales}`, qty: "1", unitPrice: r.royalty, taxRate: "0" });
    if (Number(r.marketing) > 0) lines.push({ description: `Marketing fee ${Number(r.marketing_pct)}% on ${sales}`, qty: "1", unitPrice: r.marketing, taxRate: "0" });
  }
  if (!lines.length) throw new UserError("No fees are due for that period.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, "chain.outlet", "terms", null);
    const root = (await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL")).rows[0].id as string;
    const inv = await saveInvoiceTx(tx, ctx, { kind: "out_invoice", outletId: root, partyId: d.franchiseeId, invoiceDate: d.to, termsDays: 15, ref: `Royalty ${d.from} to ${d.to}`, lines });
    const fees = (await tx.query("SELECT COALESCE(sum(u::numeric), 0)::numeric(20, 2)::text AS s FROM unnest($1::text[]) u", [lines.map((l) => l.unitPrice)])).rows[0].s as string;
    await tx.query("INSERT INTO chain_royalty_run (tenant_id, franchisee_id, period_start, period_end, invoice_id, fees, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ctx.tenantId, d.franchiseeId, d.from, d.to, inv.id, fees, ctx.userId]);
    return inv;
  }).catch((err) => {
    if ((uniqueViolation(err) ?? "").includes("franchisee_id_period")) throw new UserError("That period has already been billed to this franchisee.");
    throw err;
  });
}

export async function listRoyaltyRuns(ctx: Ctx): Promise<{ franchisee_name: string; period_start: string; period_end: string; fees: string; invoice_id: string; number: string | null }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, "chain.outlet", "terms", null);
    const r = await tx.query("SELECT p.name AS franchisee_name, r.period_start::text AS period_start, r.period_end::text AS period_end, r.fees::text AS fees, r.invoice_id, i.number FROM chain_royalty_run r JOIN party p ON p.id = r.franchisee_id JOIN invoice i ON i.id = r.invoice_id ORDER BY r.created_at DESC LIMIT 100");
    return r.rows;
  });
}
