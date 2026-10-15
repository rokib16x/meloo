import { onEvent } from "@/platform/events";
import type { BarcodePayload, PricePayload } from "../pos/service";

/**
 * Price lists. For each line the till has not priced by hand, look for the best list price:
 * the customer's own list first, then the default list; within a list, the largest quantity break that is reached.
 */
onEvent<PricePayload>("pos.price", "retail_pos", async (tx, _ctx, p) => {
  for (const l of p.lines) {
    if (l.fixed) continue;
    const r = await tx.query(
      `WITH mine AS (SELECT list_id FROM retail_customer_list WHERE party_id = $3)
       SELECT pr.price::text AS price
         FROM retail_price pr JOIN retail_price_list l ON l.id = pr.list_id
        WHERE pr.product_id = $1 AND pr.min_qty <= $2::numeric AND l.is_active
          AND (l.starts_on IS NULL OR l.starts_on <= current_date) AND (l.ends_on IS NULL OR l.ends_on >= current_date)
          AND (l.is_default OR l.id IN (SELECT list_id FROM mine))
        ORDER BY (l.id IN (SELECT list_id FROM mine)) DESC, pr.min_qty DESC LIMIT 1`,
      [l.productId, l.qty, p.customerId],
    );
    if (r.rows[0]) l.price = r.rows[0].price as string;
  }
});

// Pack and carton barcodes win over the product's own, because they carry a quantity.
onEvent<BarcodePayload>("pos.barcode", "retail_pos", async (tx, _ctx, p) => {
  const r = await tx.query("SELECT b.product_id, b.pack_qty::text AS qty FROM retail_barcode b JOIN product x ON x.id = b.product_id AND x.is_active WHERE b.code = $1", [p.code]);
  if (r.rows[0]) p.hit = { productId: r.rows[0].product_id as string, qty: r.rows[0].qty as string };
});
