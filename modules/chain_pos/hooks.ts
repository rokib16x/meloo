import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import type { CheckPayload, PricePayload } from "../pos/service";

/**
 * The price pushed to this outlet, if any. It replaces the product's own price, but never a price someone typed or a
 * price list already set (those differ from the base price), so a list or a manager's price still wins.
 */
onEvent<PricePayload>("pos.price", "chain_pos", async (tx, _ctx, p) => {
  for (const l of p.lines) {
    if (l.fixed || l.price !== l.base) continue;
    const r = await tx.query(
      `SELECT o.price::text AS price FROM chain_outlet_price o JOIN chain_price_push k ON k.id = o.push_id AND k.status = 'pushed'
        WHERE o.outlet_id = $1 AND o.product_id = $2 AND o.effective_from <= current_date
        ORDER BY o.effective_from DESC, k.pushed_at DESC LIMIT 1`,
      [p.outletId, l.productId],
    );
    if (r.rows[0]) l.price = r.rows[0].price as string;
  }
});

// An outlet on a central menu may not sell anything outside it.
onEvent<CheckPayload>("pos.checkout.check", "chain_pos", async (tx, _ctx, p) => {
  const m = await tx.query("SELECT menu_id FROM chain_menu_outlet WHERE outlet_id = $1", [p.outletId]);
  if (!m.rows[0]) return;
  const ok = await tx.query("SELECT product_id FROM chain_menu_item WHERE menu_id = $1 AND product_id = ANY($2::uuid[])", [m.rows[0].menu_id, p.lines.map((l) => l.productId)]);
  const allowed = new Set(ok.rows.map((r) => r.product_id as string));
  const bad = p.lines.find((l) => !allowed.has(l.productId));
  if (bad) {
    const n = await tx.query("SELECT name FROM product WHERE id = $1", [bad.productId]);
    throw new UserError(`${n.rows[0]?.name ?? "That item"} isn't on this outlet's menu.`);
  }
});
