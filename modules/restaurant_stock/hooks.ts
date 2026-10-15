import type { Tx } from "@/platform/db/pool";
import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import { issueStockTx } from "../inventory/service";
import type { TabPaidPayload } from "../restaurant/service";

async function stockLocation(tx: Tx, outletId: string): Promise<string | null> {
  const r = await tx.query("SELECT id FROM location WHERE outlet_id = $1 AND kind = 'internal' AND owner_party_id IS NULL AND is_active ORDER BY created_at LIMIT 1", [outletId]);
  return (r.rows[0]?.id as string | undefined) ?? null;
}

/**
 * A paid tab uses up what each item's recipe lists, and what its chosen options add, in the outlet's stock.
 * Missing stock never blocks a payment: the guest has already eaten. The shortfall is recorded for the manager.
 */
onEvent<TabPaidPayload>("rest.tab.paid", "restaurant_stock", async (tx, ctx, { tab, lines }) => {
  const need: { product_id: string; qty: string }[] = [];
  for (const l of lines) {
    const rec = await tx.query(
      `SELECT rl.product_id, round(rl.qty * $2::numeric / r.yield_qty, 6)::text AS qty FROM rest_recipe r JOIN rest_recipe_line rl ON rl.recipe_id = r.id WHERE r.product_id = $1`,
      [l.product_id, l.qty],
    );
    need.push(...rec.rows);
    for (const m of l.modifiers) {
      const extra = await tx.query("SELECT product_id, round(qty * $2::numeric, 6)::text AS qty FROM rest_modifier_ingredient WHERE modifier_id = $1", [m.id, l.qty]);
      need.push(...extra.rows);
    }
  }
  if (!need.length) return;
  // Add up per ingredient so one ingredient is issued once.
  const total = await tx.query("SELECT p AS product_id, sum(q::numeric)::text AS qty FROM unnest($1::uuid[], $2::text[]) AS x(p, q) GROUP BY p", [need.map((n) => n.product_id), need.map((n) => n.qty)]);
  const loc = await stockLocation(tx, tab.outlet_id);
  for (const n of total.rows as { product_id: string; qty: string }[]) {
    if (!loc) {
      await tx.query("INSERT INTO rest_stock_shortage (tenant_id, tab_id, product_id, qty) VALUES ($1,$2,$3,$4)", [ctx.tenantId, tab.id, n.product_id, n.qty]);
      continue;
    }
    try {
      await issueStockTx(tx, ctx, { productId: n.product_id, fromLocationId: loc, qty: n.qty, refType: "rest_tab", refId: tab.id, note: tab.number });
    } catch (err) {
      // issueStockTx refuses before touching anything when stock is short, so the transaction is still healthy.
      if (err instanceof UserError && /enough stock/.test(err.message)) {
        await tx.query("INSERT INTO rest_stock_shortage (tenant_id, tab_id, product_id, qty) VALUES ($1,$2,$3,$4)", [ctx.tenantId, tab.id, n.product_id, n.qty]);
      } else throw err;
    }
  }
});
