import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, optionalDate, quantity, uuid } from "@/platform/data/validate";
import { UserError, pgCode } from "@/platform/errors";
import { emit } from "@/platform/events";
import { assertCan, assertCanCreateAt, assertRowAccess, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { getPurchaseOrderTx, refreshPurchaseStatus, type PurchaseOrder } from "../purchase/service";
import { mapStockError, receiveStockTx, type Location } from "../inventory/service";

const RECEIPT = "purchase_stock.receipt";

export interface Receipt {
  id: string;
  outlet_id: string;
  order_id: string;
  number: string;
  status: "draft" | "done" | "cancelled";
  location_id: string;
  note: string | null;
  done_at: string | null;
}
export interface ReceiptLine {
  id: string;
  order_line_id: string;
  qty: string;
  lot_code: string | null;
  expiry_date: string | null;
  product_name: string;
}

const input = z.object({
  orderId: uuid(),
  locationId: uuid("Choose where the goods go."),
  note: z.string().trim().max(500).optional(),
  lines: z
    .array(z.object({ orderLineId: uuid(), qty: quantity, lotCode: z.string().trim().max(60).optional(), expiryDate: optionalDate }))
    .min(1, "Enter a quantity for at least one line.")
    .max(200),
});
export type ReceiptInput = z.input<typeof input>;

function friendly(err: unknown): never {
  if (pgCode(err) === "23514" && String((err as Error).message).includes("qty_received")) throw new UserError("That is more than was ordered.");
  return mapStockError(err);
}

/** How much of each order line can still be received (ordered minus received), in the product's unit. */
export async function receivableLines(tx: Tx, orderId: string): Promise<{ order_line_id: string; remaining: string }[]> {
  const r = await tx.query(
    `SELECT l.id AS order_line_id, (l.qty - l.qty_received)::text AS remaining
       FROM purchase_line l JOIN product p ON p.id = l.product_id
      WHERE l.order_id = $1 AND p.kind = 'goods' AND l.qty > l.qty_received ORDER BY l.seq`,
    [orderId],
  );
  return r.rows;
}

/** Draft a goods receipt for some of an order's lines. Nothing moves in stock until it is validated. */
export async function createReceipt(ctx: Ctx, raw: ReceiptInput): Promise<Receipt> {
  const d = check(input, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const order = await getPurchaseOrderTx(tx, ctx, d.orderId);
    if (order.status !== "confirmed" && order.status !== "received") throw new UserError("Goods can only be received against a confirmed order.");
    const loc = await getRow<Location>(tx, ctx, catalogue, "inventory.location", d.locationId).catch(() => {
      throw new UserError("That location doesn't exist or you can't use it.");
    });
    if (loc.kind !== "internal" || !loc.is_active) throw new UserError("Choose an active stock location.");
    await assertCanCreateAt(tx, ctx, catalogue, RECEIPT, loc.outlet_id);

    const remaining = new Map((await receivableLines(tx, d.orderId)).map((r) => [r.order_line_id, r.remaining]));
    for (const l of d.lines) {
      const left = remaining.get(l.orderLineId);
      if (left === undefined) throw new UserError("One of the lines can't be received (it's a service, fully received, or not on this order).");
      const over = await tx.query("SELECT $1::numeric > $2::numeric AS over", [l.qty, left]);
      if (over.rows[0].over) throw new UserError("That is more than is still to be received.");
    }

    const receipt = await insertRow<Receipt>(tx, ctx, catalogue, RECEIPT, {
      outlet_id: loc.outlet_id,
      order_id: d.orderId,
      number: await nextNumber(tx, ctx.tenantId, "purchase_stock.receipt", "RC"),
      location_id: loc.id,
      note: d.note || null,
      created_by: ctx.userId,
    });
    for (const l of d.lines) {
      await tx.query("INSERT INTO receipt_line (tenant_id, receipt_id, order_line_id, qty, lot_code, expiry_date) VALUES ($1,$2,$3,$4,$5,$6)", [
        ctx.tenantId,
        receipt.id,
        l.orderLineId,
        l.qty,
        l.lotCode || null,
        l.expiryDate ?? null,
      ]);
    }
    const prods = await tx.query("SELECT DISTINCT pl.product_id FROM receipt_line rl JOIN purchase_line pl ON pl.id = rl.order_line_id WHERE rl.receipt_id = $1", [receipt.id]);
    await emit(tx, ctx, "receipt.created", { receiptId: receipt.id, number: receipt.number, productIds: prods.rows.map((x) => x.product_id as string) });
    return receipt;
  }).catch(friendly);
}

/**
 * The goods have arrived: put them into stock at the order's price, record what was received on the order,
 * and move the order along. All of it, or none of it.
 */
export async function validateReceipt(ctx: Ctx, id: string): Promise<Receipt> {
  return withTenant(ctx.tenantId, async (tx) => {
    const r = await getRow<Receipt>(tx, ctx, catalogue, RECEIPT, id);
    if (r.status !== "draft") throw new UserError("This receipt has already been processed.");
    await assertRowAccess(tx, ctx, catalogue, RECEIPT, "write", id);
    const order = await getPurchaseOrderTx(tx, ctx, r.order_id);
    if (order.status !== "confirmed" && order.status !== "received") throw new UserError("The order is no longer open for receiving.");

    const lines = await tx.query(
      `SELECT rl.id, rl.qty::text AS qty, rl.lot_code, rl.expiry_date::text AS expiry_date, pl.id AS order_line_id, pl.product_id, pl.unit_cost::text AS unit_cost
         FROM receipt_line rl JOIN purchase_line pl ON pl.id = rl.order_line_id WHERE rl.receipt_id = $1 ORDER BY pl.seq`,
      [id],
    );
    await emit(tx, ctx, "receipt.validating", { receiptId: r.id, number: r.number, productIds: [...new Set(lines.rows.map((x) => x.product_id as string))] });
    for (const l of lines.rows) {
      await receiveStockTx(tx, ctx, {
        productId: l.product_id,
        toLocationId: r.location_id,
        qty: l.qty,
        unitCost: l.unit_cost,
        lotCode: l.lot_code ?? undefined,
        expiryDate: l.expiry_date ?? undefined,
        refType: "receipt",
        refId: r.id,
        note: `Received on ${r.number} for ${order.number}`,
      });
      await tx.query("UPDATE purchase_line SET qty_received = qty_received + $2 WHERE id = $1", [l.order_line_id, l.qty]);
    }
    await tx.query("UPDATE receipt SET status = 'done', done_at = now() WHERE id = $1", [id]);
    await refreshPurchaseStatus(tx, r.order_id);
    return getRow<Receipt>(tx, ctx, catalogue, RECEIPT, id);
  }).catch(friendly);
}

/** Throw away a draft receipt. Validated receipts stay as history. */
export async function deleteDraftReceipt(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const r = await getRow<Receipt>(tx, ctx, catalogue, RECEIPT, id);
    if (r.status !== "draft") throw new UserError("Only draft receipts can be deleted.");
    await deleteRow(tx, ctx, catalogue, RECEIPT, id);
  });
}

export async function listReceipts(ctx: Ctx, orderId: string): Promise<(Receipt & { lines: ReceiptLine[]; location_name: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getPurchaseOrderTx(tx, ctx, orderId); // proves the person may see the order
    const rs = await tx.query(
      `SELECT r.id, r.outlet_id, r.order_id, r.number, r.status, r.location_id, r.note, r.done_at, l.name AS location_name
         FROM receipt r JOIN location l ON l.id = r.location_id WHERE r.order_id = $1 ORDER BY r.created_at, r.id`,
      [orderId],
    );
    const out = [];
    for (const r of rs.rows) {
      const lines = await tx.query(
        `SELECT rl.id, rl.order_line_id, rl.qty::text AS qty, rl.lot_code, rl.expiry_date::text AS expiry_date, p.name AS product_name
           FROM receipt_line rl JOIN purchase_line pl ON pl.id = rl.order_line_id JOIN product p ON p.id = pl.product_id
          WHERE rl.receipt_id = $1 ORDER BY pl.seq`,
        [r.id],
      );
      out.push({ ...r, lines: lines.rows });
    }
    return out;
  });
}

export interface ReceiptListRow {
  id: string;
  number: string;
  status: Receipt["status"];
  created_at: string;
  done_at: string | null;
  order_id: string;
  order_number: string;
  supplier_name: string;
  location_name: string;
  line_count: number;
  late: boolean;
}

/** Every receipt the person may see, newest first, for the Receipts screen. */
export async function listAllReceipts(ctx: Ctx, f: { status?: Receipt["status"]; q?: string; limit?: number } = {}): Promise<ReceiptListRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "purchase.order", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "purchase.order", "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.status) extra.push(`r.status = $${params.push(f.status)}`);
    if (f.q?.trim()) {
      const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      extra.push(`(r.number ILIKE ${p} OR o.number ILIKE ${p} OR s.name ILIKE ${p})`);
    }
    const { rows } = await tx.query(
      `SELECT r.id, r.number, r.status, r.created_at::text AS created_at, r.done_at::text AS done_at, r.order_id, o.number AS order_number,
              s.name AS supplier_name, l.name AS location_name,
              (SELECT count(*)::int FROM receipt_line rl WHERE rl.receipt_id = r.id) AS line_count,
              (r.status = 'draft' AND o.expected_date IS NOT NULL AND o.expected_date < current_date) AS late
         FROM receipt r
         JOIN (SELECT * FROM purchase_order WHERE ${scope.sql}) o ON o.id = r.order_id
         JOIN party s ON s.id = o.supplier_id
         JOIN location l ON l.id = r.location_id
        ${extra.length ? "WHERE " + extra.join(" AND ") : ""}
        ORDER BY r.created_at DESC, r.id LIMIT ${Math.min(f.limit ?? 200, 500)}`,
      params,
    );
    return rows as ReceiptListRow[];
  });
}

/** The counts on the Receipts card of the Inventory overview. */
export async function receiptSummary(ctx: Ctx): Promise<{ toReceive: number; late: number; waitingOrders: number; doneThisMonth: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "purchase.order", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "purchase.order", "read");
    const { rows } = await tx.query(
      `SELECT count(*) FILTER (WHERE r.status = 'draft')::int AS to_receive,
              count(*) FILTER (WHERE r.status = 'draft' AND o.expected_date < current_date)::int AS late,
              count(*) FILTER (WHERE r.status = 'done' AND r.done_at >= date_trunc('month', now()))::int AS done_month
         FROM receipt r JOIN (SELECT * FROM purchase_order WHERE ${scope.sql}) o ON o.id = r.order_id`,
      scope.params,
    );
    const waiting = await tx.query(`SELECT count(*)::int AS n FROM (SELECT * FROM purchase_order WHERE ${scope.sql}) o WHERE o.status = 'confirmed'`, scope.params);
    const r = rows[0];
    return { toReceive: r.to_receive, late: r.late, waitingOrders: waiting.rows[0].n, doneThisMonth: r.done_month };
  });
}

export type { PurchaseOrder };
