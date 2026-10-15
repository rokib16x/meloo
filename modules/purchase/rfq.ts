import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { nextNumber } from "@/platform/data/numbering";
import { check, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { savePurchaseOrder } from "./service";

const RFQ = "purchase.rfq";

export interface Rfq { id: string; number: string; status: "open" | "awarded" | "cancelled"; note: string | null; created_at: string; suppliers: number; quoted: number; order_id: string | null }
export interface RfqView {
  rfq: { id: string; number: string; status: "open" | "awarded" | "cancelled"; note: string | null; order_id: string | null; awarded_supplier_id: string | null };
  lines: { id: string; product_id: string; sku: string; name: string; qty: string }[];
  suppliers: { id: string; name: string; prices: Record<string, string>; total: string | null; complete: boolean; best: boolean }[];
}

const cents = (v: string) => Math.round(Number(v) * 100);

export async function createRfq(ctx: Ctx, input: { note?: string; lines: { productId: string; qty: string }[]; supplierIds: string[] }): Promise<{ id: string; number: string }> {
  const d = check(z.object({ note: z.string().trim().max(1000).optional(), lines: z.array(z.object({ productId: uuid("Choose a product for every line."), qty: quantity })).min(1, "Add at least one product.").max(100), supplierIds: z.array(z.string().uuid()).min(2, "Ask at least two suppliers to compare them.").max(20) }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RFQ, "create");
    const sup = await tx.query("SELECT count(*)::int AS n FROM party WHERE id = ANY($1::uuid[]) AND is_supplier AND is_active", [[...new Set(d.supplierIds)]]);
    if (sup.rows[0].n !== new Set(d.supplierIds).size) throw new UserError("Every one of them must be an active supplier.");
    const number = await nextNumber(tx, ctx.tenantId, "purchase.rfq", "RFQ");
    const id = (await tx.query("INSERT INTO rfq (tenant_id, number, note, created_by) VALUES ($1,$2,$3,$4) RETURNING id", [ctx.tenantId, number, d.note || null, ctx.userId])).rows[0].id as string;
    let seq = 0;
    for (const l of d.lines) await tx.query("INSERT INTO rfq_line (tenant_id, rfq_id, seq, product_id, qty) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, id, ++seq, l.productId, l.qty]);
    for (const s of new Set(d.supplierIds)) await tx.query("INSERT INTO rfq_supplier (tenant_id, rfq_id, supplier_id) VALUES ($1,$2,$3)", [ctx.tenantId, id, s]);
    return { id, number };
  });
}

export async function listRfqs(ctx: Ctx): Promise<Rfq[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RFQ, "read");
    return (
      await tx.query(
        `SELECT r.id, r.number, r.status, r.note, r.created_at::text, r.order_id,
                (SELECT count(*)::int FROM rfq_supplier s WHERE s.rfq_id = r.id) AS suppliers,
                (SELECT count(DISTINCT q.supplier_id)::int FROM rfq_quote q WHERE q.rfq_id = r.id) AS quoted
           FROM rfq r ORDER BY r.created_at DESC LIMIT 200`,
      )
    ).rows;
  });
}

/** Record what one supplier quoted for each line (a missing line means they didn't quote it). Quoting again replaces. */
export async function recordQuote(ctx: Ctx, rfqId: string, supplierId: string, prices: Record<string, string>): Promise<void> {
  const p = check(z.record(z.string().uuid(), unitPrice), prices, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RFQ, "write");
    const r = (await tx.query("SELECT status FROM rfq WHERE id = $1 FOR UPDATE", [rfqId])).rows[0];
    if (!r) throw new UserError("That request doesn't exist.");
    if (r.status !== "open") throw new UserError("This request is closed.");
    if (!(await tx.query("SELECT 1 FROM rfq_supplier WHERE rfq_id = $1 AND supplier_id = $2", [rfqId, supplierId])).rowCount) throw new UserError("That supplier wasn't asked.");
    const lines = new Set((await tx.query("SELECT id FROM rfq_line WHERE rfq_id = $1", [rfqId])).rows.map((x) => x.id as string));
    if (Object.keys(p).some((k) => !lines.has(k))) throw new UserError("One of the lines isn't on this request.");
    await tx.query("DELETE FROM rfq_quote WHERE rfq_id = $1 AND supplier_id = $2", [rfqId, supplierId]);
    for (const [lineId, cost] of Object.entries(p)) await tx.query("INSERT INTO rfq_quote (tenant_id, rfq_id, supplier_id, line_id, unit_cost) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, rfqId, supplierId, lineId, cost]);
  });
}

/** The comparison: each supplier's price per line and total. Only a supplier who quoted every line can win; the cheapest of them is marked best. */
export async function getRfq(ctx: Ctx, id: string): Promise<RfqView> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RFQ, "read");
    const rfq = (await tx.query("SELECT id, number, status, note, order_id, awarded_supplier_id FROM rfq WHERE id = $1", [id])).rows[0];
    if (!rfq) throw new UserError("That request doesn't exist.");
    const lines = (await tx.query("SELECT l.id, l.product_id, p.sku, p.name, l.qty::text FROM rfq_line l JOIN product p ON p.id = l.product_id WHERE l.rfq_id = $1 ORDER BY l.seq", [id])).rows;
    const sup = (await tx.query("SELECT s.supplier_id AS id, p.name FROM rfq_supplier s JOIN party p ON p.id = s.supplier_id WHERE s.rfq_id = $1 ORDER BY p.name", [id])).rows;
    const quotes = (await tx.query("SELECT supplier_id, line_id, unit_cost::text FROM rfq_quote WHERE rfq_id = $1", [id])).rows;
    const suppliers = sup.map((s) => {
      const prices: Record<string, string> = {};
      for (const q of quotes) if (q.supplier_id === s.id) prices[q.line_id] = q.unit_cost;
      const complete = lines.length > 0 && lines.every((l) => l.id in prices);
      const total = complete ? lines.reduce((n, l) => n + Math.round(Number(l.qty) * cents(prices[l.id]!)), 0) : null;
      return { id: s.id as string, name: s.name as string, prices, total: total === null ? null : (total / 100).toFixed(2), complete, best: false };
    });
    const totals = suppliers.filter((s) => s.total !== null).map((s) => Number(s.total));
    const min = totals.length ? Math.min(...totals) : null;
    for (const s of suppliers) s.best = min !== null && s.total !== null && Number(s.total) === min;
    return { rfq, lines, suppliers };
  });
}

/** Choose a supplier: a draft purchase order is made from their prices, and the request is closed. Buyers still review and confirm the order. */
export async function awardRfq(ctx: Ctx, input: { rfqId: string; supplierId: string; outletId: string }): Promise<{ orderId: string }> {
  const view = await getRfq(ctx, input.rfqId);
  if (view.rfq.status !== "open") throw new UserError("This request is closed.");
  const s = view.suppliers.find((x) => x.id === input.supplierId);
  if (!s) throw new UserError("That supplier wasn't asked.");
  if (!s.complete) throw new UserError(`${s.name} hasn't quoted every line yet.`);
  const order = await savePurchaseOrder(ctx, { outletId: input.outletId, supplierId: s.id, note: `From ${view.rfq.number}`, lines: view.lines.map((l) => ({ productId: l.product_id, qty: l.qty, unitCost: s.prices[l.id]! })) });
  await withTenant(ctx.tenantId, async (tx) => {
    await tx.query("UPDATE rfq SET status = 'awarded', awarded_supplier_id = $2, order_id = $3 WHERE id = $1 AND status = 'open'", [input.rfqId, s.id, order.id]);
  });
  return { orderId: order.id };
}

export async function cancelRfq(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RFQ, "write");
    const r = await tx.query("UPDATE rfq SET status = 'cancelled' WHERE id = $1 AND status = 'open'", [id]);
    if (!r.rowCount) throw new UserError("Only an open request can be cancelled.");
  });
}
