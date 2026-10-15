import type { Tx } from "@/platform/db/pool";
import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import { issueStockTx, returnStockTx } from "../inventory/service";
import type { PaidPayload } from "../pos/service";

/** The outlet's own stock location: the first active internal place with no client owner. */
async function stockLocation(tx: Tx, outletId: string): Promise<string> {
  const r = await tx.query("SELECT id FROM location WHERE outlet_id = $1 AND kind = 'internal' AND owner_party_id IS NULL AND is_active ORDER BY created_at LIMIT 1", [outletId]);
  if (!r.rows[0]) throw new UserError("This outlet has no stock location. Add one in Inventory before selling goods here.");
  return r.rows[0].id as string;
}

// A sale takes goods (FEFO for batch-tracked ones) out of the outlet's stock. Services have no stock.
// A refund puts goods back only for the lines the manager marked to restock.
onEvent<PaidPayload>("pos.order.paid", "pos_stock", async (tx, ctx, { order, lines }) => {
  const goods = lines.filter((l) => l.kind === "goods");
  if (!goods.length) return;
  if (order.kind === "sale") {
    const loc = await stockLocation(tx, order.outlet_id);
    for (const l of goods) await issueStockTx(tx, ctx, { productId: l.product_id, fromLocationId: loc, qty: l.qty, lotId: l.extra?.lotId ?? null, refType: "pos_order", refId: order.id, note: order.number });
  } else {
    const back = goods.filter((l) => l.restock);
    if (!back.length) return;
    const loc = await stockLocation(tx, order.outlet_id);
    for (const l of back) await returnStockTx(tx, ctx, { productId: l.product_id, toLocationId: loc, qty: l.qty, refType: "pos_order", refId: order.id, note: order.number });
  }
});
