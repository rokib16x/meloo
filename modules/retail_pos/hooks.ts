import { onEvent } from "@/platform/events";
import { UserError } from "@/platform/errors";
import { retailPriceTx } from "../retail/service";
import type { BarcodePayload, PaidPayload, PricePayload, TenderPayload } from "../pos/service";

/**
 * Price lists. For each line the till has not priced by hand, look for the best list price:
 * the customer's own list first, then the default list; within a list, the largest quantity break that is reached.
 */
onEvent<PricePayload>("pos.price", "retail_pos", async (tx, _ctx, p) => {
  for (const l of p.lines) {
    if (l.fixed) continue;
    l.price = await retailPriceTx(tx, l.productId, l.qty, p.customerId, l.price);
  }
});

// Loyalty: a customer earns a point for every `spend_per_point` spent. A refund takes back the points it earned.
onEvent<PaidPayload>("pos.order.paid", "retail_pos", async (tx, ctx, { order, payments }) => {
  if (!order.customer_id) return;
  const set = (await tx.query("SELECT enabled, spend_per_point FROM retail_loyalty_setting")).rows[0];
  if (!set?.enabled) return;
  // Points paid with don't earn points again.
  const spentPoints = payments.filter((p) => p.method === "loyalty").reduce((n, p) => n + Math.round(Number(p.amount) * 100), 0) / 100;
  const pts = (await tx.query("SELECT floor(greatest(abs($1::numeric) - $3::numeric, 0) / $2::numeric)::int AS n", [order.total, set.spend_per_point, spentPoints])).rows[0].n as number;
  if (pts <= 0) return;
  await tx.query(
    "INSERT INTO retail_loyalty_entry (tenant_id, party_id, points, reason, order_id, created_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
    [ctx.tenantId, order.customer_id, order.kind === "refund" ? -pts : pts, order.kind === "refund" ? "refund" : "sale", order.id, ctx.userId],
  );
});

// Pack and carton barcodes win over the product's own, because they carry a quantity.
onEvent<BarcodePayload>("pos.barcode", "retail_pos", async (tx, _ctx, p) => {
  const r = await tx.query("SELECT b.product_id, b.pack_qty::text AS qty FROM retail_barcode b JOIN product x ON x.id = b.product_id AND x.is_active WHERE b.code = $1", [p.code]);
  if (r.rows[0]) p.hit = { productId: r.rows[0].product_id as string, qty: r.rows[0].qty as string };
});

// Paying with a gift card or with loyalty points. Runs inside the sale, so a refused tender cancels the whole sale.
onEvent<TenderPayload>("pos.tender", "retail_pos", async (tx, ctx, { order, payments, handled }) => {
  for (const p of payments) {
    if (p.method === "gift_card") {
      const code = (p.reference ?? "").trim().toUpperCase();
      const card = (await tx.query("SELECT id FROM retail_gift_card WHERE code = $1 AND is_active", [code])).rows[0];
      if (!card) throw new UserError(code ? `Gift card ${code} wasn't found or is switched off.` : "Enter the gift card's code.");
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`gift:${card.id}`]);
      const bal = (await tx.query("SELECT COALESCE(sum(amount), 0)::text AS b FROM retail_gift_entry WHERE card_id = $1", [card.id])).rows[0].b as string;
      if (Number((await tx.query("SELECT ($1::numeric - $2::numeric)::text AS d", [p.amount, bal])).rows[0].d) > 0) throw new UserError(`Gift card ${code} only has ${Number(bal).toFixed(2)} left.`);
      await tx.query("INSERT INTO retail_gift_entry (tenant_id, card_id, amount, reason, order_id, created_by) VALUES ($1,$2,$3,'redeem',$4,$5)", [ctx.tenantId, card.id, `-${p.amount}`, order.id, ctx.userId]);
      handled.add("gift_card");
    } else if (p.method === "loyalty") {
      if (!order.customer_id) throw new UserError("Choose the customer to pay with their points.");
      const set = (await tx.query("SELECT enabled, point_value FROM retail_loyalty_setting")).rows[0];
      if (!set?.enabled || Number(set.point_value) <= 0) throw new UserError("Points can't be spent here: loyalty is off or points have no value yet.");
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`loyalty:${order.customer_id}`]);
      const need = (await tx.query("SELECT ceil($1::numeric / $2::numeric)::int AS n", [p.amount, set.point_value])).rows[0].n as number;
      const have = (await tx.query("SELECT COALESCE(sum(points), 0)::int AS n FROM retail_loyalty_entry WHERE party_id = $1", [order.customer_id])).rows[0].n as number;
      if (need > have) throw new UserError(`They have ${have} points, and ${need} are needed for this amount.`);
      await tx.query("INSERT INTO retail_loyalty_entry (tenant_id, party_id, points, reason, order_id, note, created_by) VALUES ($1,$2,$3,'redeem',$4,$5,$6)", [ctx.tenantId, order.customer_id, -need, order.id, `Paid ${p.amount} with points`, ctx.userId]);
      handled.add("loyalty");
    }
  }
});
