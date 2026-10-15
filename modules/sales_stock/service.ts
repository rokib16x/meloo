import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, quantity, uuid } from "@/platform/data/validate";
import { UserError, pgCode } from "@/platform/errors";
import { assertCanCreateAt, assertRowAccess, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { getSalesOrderTx, refreshSalesStatus } from "../sales/service";
import { issueStockTx, mapStockError, type Location, type PickStrategy } from "../inventory/service";

const DELIVERY = "sales_stock.delivery";

export interface Delivery {
  id: string;
  outlet_id: string;
  order_id: string;
  number: string;
  status: "draft" | "done" | "cancelled";
  location_id: string;
  strategy: PickStrategy;
  note: string | null;
  done_at: string | null;
}
export interface DeliveryLine {
  id: string;
  order_line_id: string;
  qty: string;
  product_name: string;
}

const input = z.object({
  orderId: uuid(),
  locationId: uuid("Choose where the goods come from."),
  strategy: z.enum(["fefo", "fifo"]).default("fefo"),
  note: z.string().trim().max(500).optional(),
  lines: z.array(z.object({ orderLineId: uuid(), qty: quantity })).min(1, "Enter a quantity for at least one line.").max(200),
});
export type DeliveryInput = z.input<typeof input>;

function friendly(err: unknown): never {
  if (pgCode(err) === "23514" && String((err as Error).message).includes("qty_delivered")) throw new UserError("That is more than was ordered.");
  return mapStockError(err);
}

/** How much of each order line is still to be delivered (goods only). */
export async function deliverableLines(tx: Tx, orderId: string): Promise<{ order_line_id: string; remaining: string }[]> {
  const r = await tx.query(
    `SELECT l.id AS order_line_id, (l.qty - l.qty_delivered)::text AS remaining
       FROM sales_line l JOIN product p ON p.id = l.product_id
      WHERE l.order_id = $1 AND p.kind = 'goods' AND l.qty > l.qty_delivered ORDER BY l.seq`,
    [orderId],
  );
  return r.rows;
}

/** Draft a delivery for some of an order's lines. Stock only moves when the delivery is validated. */
export async function createDelivery(ctx: Ctx, raw: DeliveryInput): Promise<Delivery> {
  const d = check(input, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const order = await getSalesOrderTx(tx, ctx, d.orderId);
    if (order.status !== "confirmed" && order.status !== "delivered") throw new UserError("Goods can only be delivered against a confirmed order.");
    const loc = await getRow<Location>(tx, ctx, catalogue, "inventory.location", d.locationId).catch(() => {
      throw new UserError("That location doesn't exist or you can't use it.");
    });
    if (loc.kind !== "internal" || !loc.is_active) throw new UserError("Choose an active stock location.");
    if (loc.owner_party_id) throw new UserError("That location holds a client's own goods. Sales deliveries come from your own stock.");
    await assertCanCreateAt(tx, ctx, catalogue, DELIVERY, loc.outlet_id);

    const remaining = new Map((await deliverableLines(tx, d.orderId)).map((r) => [r.order_line_id, r.remaining]));
    for (const l of d.lines) {
      const left = remaining.get(l.orderLineId);
      if (left === undefined) throw new UserError("One of the lines can't be delivered (it's a service, fully delivered, or not on this order).");
      if ((await tx.query("SELECT $1::numeric > $2::numeric AS over", [l.qty, left])).rows[0].over) throw new UserError("That is more than is still to be delivered.");
    }
    const delivery = await insertRow<Delivery>(tx, ctx, catalogue, DELIVERY, {
      outlet_id: loc.outlet_id,
      order_id: d.orderId,
      number: await nextNumber(tx, ctx.tenantId, "sales_stock.delivery", "DL"),
      location_id: loc.id,
      strategy: d.strategy,
      note: d.note || null,
      created_by: ctx.userId,
    });
    for (const l of d.lines) {
      await tx.query("INSERT INTO delivery_line (tenant_id, delivery_id, order_line_id, qty) VALUES ($1,$2,$3,$4)", [ctx.tenantId, delivery.id, l.orderLineId, l.qty]);
    }
    return delivery;
  }).catch(friendly);
}

/**
 * The goods leave: take them from stock (earliest expiry first by default, recording each batch's cost),
 * record the delivered quantities on the order, and move the order along. All of it, or none of it.
 */
export async function validateDelivery(ctx: Ctx, id: string): Promise<Delivery> {
  return withTenant(ctx.tenantId, async (tx) => {
    const dl = await getRow<Delivery>(tx, ctx, catalogue, DELIVERY, id);
    if (dl.status !== "draft") throw new UserError("This delivery has already been processed.");
    await assertRowAccess(tx, ctx, catalogue, DELIVERY, "write", id);
    const order = await getSalesOrderTx(tx, ctx, dl.order_id);
    if (order.status !== "confirmed" && order.status !== "delivered") throw new UserError("The order is no longer open for delivery.");

    const lines = await tx.query(
      `SELECT dl.qty::text AS qty, sl.id AS order_line_id, sl.product_id
         FROM delivery_line dl JOIN sales_line sl ON sl.id = dl.order_line_id WHERE dl.delivery_id = $1 ORDER BY sl.seq`,
      [id],
    );
    for (const l of lines.rows) {
      await issueStockTx(tx, ctx, { productId: l.product_id, fromLocationId: dl.location_id, qty: l.qty, strategy: dl.strategy, refType: "delivery", refId: dl.id, note: `Delivered on ${dl.number} for ${order.number}` });
      await tx.query("UPDATE sales_line SET qty_delivered = qty_delivered + $2 WHERE id = $1", [l.order_line_id, l.qty]);
    }
    await tx.query("UPDATE delivery SET status = 'done', done_at = now() WHERE id = $1", [id]);
    await refreshSalesStatus(tx, dl.order_id);
    return getRow<Delivery>(tx, ctx, catalogue, DELIVERY, id);
  }).catch(friendly);
}

export async function deleteDraftDelivery(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const d = await getRow<Delivery>(tx, ctx, catalogue, DELIVERY, id);
    if (d.status !== "draft") throw new UserError("Only draft deliveries can be deleted.");
    await deleteRow(tx, ctx, catalogue, DELIVERY, id);
  });
}

export async function listDeliveries(ctx: Ctx, orderId: string): Promise<(Delivery & { lines: DeliveryLine[]; location_name: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getSalesOrderTx(tx, ctx, orderId);
    const ds = await tx.query(
      `SELECT d.id, d.outlet_id, d.order_id, d.number, d.status, d.location_id, d.strategy, d.note, d.done_at, l.name AS location_name
         FROM delivery d JOIN location l ON l.id = d.location_id WHERE d.order_id = $1 ORDER BY d.created_at, d.id`,
      [orderId],
    );
    const out = [];
    for (const d of ds.rows) {
      const lines = await tx.query(
        `SELECT dl.id, dl.order_line_id, dl.qty::text AS qty, p.name AS product_name
           FROM delivery_line dl JOIN sales_line sl ON sl.id = dl.order_line_id JOIN product p ON p.id = sl.product_id
          WHERE dl.delivery_id = $1 ORDER BY sl.seq`,
        [d.id],
      );
      out.push({ ...d, lines: lines.rows });
    }
    return out;
  });
}
