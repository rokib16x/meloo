import { UserError } from "@/platform/errors";
import { withTenant } from "@/platform/db/tx";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { reorderReport } from "../inventory/service";
import { savePurchaseOrder } from "../purchase/service";

export interface Suggestion { supplier_id: string | null; supplier_name: string | null; lines: { product_id: string; sku: string; name: string; qty: string; unit_cost: string; short_by: string }[] }

/**
 * What to buy: for every product below its reorder point, the amount to order (the set order quantity, else what is short) from the
 * supplier with the lowest price for that quantity. Products nobody is known to supply come back under "no supplier".
 */
export async function suggestOrders(ctx: Ctx): Promise<Suggestion[]> {
  const low = (await reorderReport(ctx)).filter((r) => Number(r.short_by) > 0);
  if (!low.length) return [];
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "purchase.vendorprice", "read");
    const groups = new Map<string, Suggestion>();
    const add = (key: string, s: Omit<Suggestion, "lines">, line: Suggestion["lines"][number]) => {
      const g = groups.get(key) ?? { ...s, lines: [] };
      g.lines.push(line);
      groups.set(key, g);
    };
    for (const r of low) {
      const qty = Number(r.reorder_qty) > 0 ? r.reorder_qty : r.short_by;
      const best = (
        await tx.query(
          `SELECT v.supplier_id, s.name AS supplier_name, v.price::text AS price FROM vendor_price v JOIN party s ON s.id = v.supplier_id
            WHERE v.product_id = $1 AND v.min_qty <= $2::numeric AND s.is_active ORDER BY v.price, v.lead_days LIMIT 1`,
          [r.product_id, qty],
        )
      ).rows[0];
      const line = { product_id: r.product_id, sku: r.sku, name: r.name, qty: String(Number(qty)), unit_cost: best?.price ?? "0", short_by: String(Number(r.short_by)) };
      add(best?.supplier_id ?? "none", { supplier_id: best?.supplier_id ?? null, supplier_name: best?.supplier_name ?? null }, line);
    }
    return [...groups.values()].sort((a, b) => (a.supplier_name === null ? 1 : 0) - (b.supplier_name === null ? 1 : 0) || (a.supplier_name ?? "").localeCompare(b.supplier_name ?? ""));
  });
}

/** Draft one purchase order per chosen supplier from the suggestions. Drafts only: a buyer still reviews and confirms them. */
export async function draftSuggestedOrders(ctx: Ctx, input: { outletId: string; supplierIds: string[] }): Promise<{ orders: number }> {
  if (!input.supplierIds.length) throw new UserError("Choose at least one supplier.");
  const all = await suggestOrders(ctx);
  let orders = 0;
  for (const g of all) {
    if (!g.supplier_id || !input.supplierIds.includes(g.supplier_id)) continue;
    await savePurchaseOrder(ctx, { outletId: input.outletId, supplierId: g.supplier_id, note: "Suggested from reorder points", lines: g.lines.map((l) => ({ productId: l.product_id, qty: l.qty, unitCost: l.unit_cost })) });
    orders++;
  }
  if (!orders) throw new UserError("Nothing to order from the chosen suppliers.");
  return { orders };
}
