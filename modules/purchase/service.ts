import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, isoDate, percent, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode } from "@/platform/errors";
import { redactRows } from "@/platform/security/fields";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import type { Party } from "../contacts/service";
import type { Product } from "../catalog/service";

const ORDER = "purchase.order";

export type PurchaseStatus = "draft" | "confirmed" | "received" | "done" | "cancelled";

export interface PurchaseOrder {
  id: string;
  outlet_id: string;
  number: string;
  supplier_id: string;
  status: PurchaseStatus;
  order_date: string;
  expected_date: string | null;
  note: string | null;
  subtotal: string;
  tax_total: string;
  total: string;
  created_by: string;
  confirmed_at: string | null;
  tags: Record<string, string>;
}
export interface PurchaseLine {
  id: string;
  order_id: string;
  seq: number;
  product_id: string;
  sku: string;
  product_name: string;
  kind: "goods" | "service";
  description: string | null;
  qty: string;
  unit_cost: string;
  tax_rate: string;
  line_subtotal: string;
  tax_amount: string;
  qty_received: string;
  qty_billed: string;
}
export interface PurchaseOrderView extends PurchaseOrder {
  supplier_name: string;
  lines: PurchaseLine[];
}

const lineInput = z.object({
  productId: uuid("Choose a product for every line."),
  description: z.string().trim().max(300).optional(),
  qty: quantity,
  unitCost: unitPrice,
  taxRate: percent.default("0"),
});
const orderInput = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  outletId: uuid("Choose the outlet this order is for."),
  supplierId: uuid("Choose a supplier."),
  expectedDate: isoDate.optional().or(z.literal("").transform(() => undefined)),
  note: z.string().trim().max(2000).optional(),
  tags: z.record(z.string().uuid(), z.string().uuid()).optional(),
  lines: z.array(lineInput).min(1, "Add at least one line.").max(200),
});
export type PurchaseOrderInput = z.input<typeof orderInput>;

const parse = (input: unknown) => check(orderInput, input, UserError);

function friendly(err: unknown): never {
  if (pgCode(err) === "23514" && String((err as Error).message).includes("not a draft")) throw new UserError("Only draft orders can be changed.");
  if (pgCode(err) === "23514" && String((err as Error).message).includes("only drafts")) throw new UserError("Only draft orders can be deleted. Cancel it instead.");
  if (pgCode(err) === "23514" && String((err as Error).message).includes("qty_received")) throw new UserError("That is more than was ordered.");
  throw err;
}

/** Recompute the order's totals from its lines (exact decimal arithmetic in the database). */
async function recompute(tx: Tx, orderId: string): Promise<void> {
  await tx.query(
    `UPDATE purchase_order o SET subtotal = t.s, tax_total = t.x, total = t.s + t.x, updated_at = now()
       FROM (SELECT COALESCE(sum(line_subtotal), 0) AS s, COALESCE(sum(tax_amount), 0) AS x FROM purchase_line WHERE order_id = $1) t
      WHERE o.id = $1`,
    [orderId],
  );
}

async function replaceLines(tx: Tx, ctx: Ctx, orderId: string, lines: z.output<typeof lineInput>[]): Promise<void> {
  await tx.query("DELETE FROM purchase_line WHERE order_id = $1", [orderId]);
  let seq = 0;
  for (const l of lines) {
    // Reading the product also proves the person may see it (and that it belongs to this company).
    await getRow<Product>(tx, ctx, catalogue, "catalog.product", l.productId).catch(() => {
      throw new UserError("One of the products doesn't exist or you can't use it.");
    });
    await tx.query(
      "INSERT INTO purchase_line (tenant_id, order_id, seq, product_id, description, qty, unit_cost, tax_rate) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      [ctx.tenantId, orderId, ++seq, l.productId, l.description || null, l.qty, l.unitCost, l.taxRate],
    );
  }
}

async function loadSupplier(tx: Tx, ctx: Ctx, id: string): Promise<Party> {
  const p = await getRow<Party>(tx, ctx, catalogue, "contacts.party", id).catch(() => {
    throw new UserError("That supplier doesn't exist or you can't use it.");
  });
  if (!p.is_supplier) throw new UserError(`${p.name} isn't marked as a supplier. Edit the contact first.`);
  if (!p.is_active) throw new UserError(`${p.name} is inactive.`);
  return p;
}

/** Create a draft order, or replace the contents of an existing draft. */
export async function savePurchaseOrder(ctx: Ctx, input: PurchaseOrderInput): Promise<PurchaseOrder> {
  const d = parse(input);
  return withTenant(ctx.tenantId, async (tx) => {
    await loadSupplier(tx, ctx, d.supplierId);
    let order: PurchaseOrder;
    if (d.id) {
      const cur = await getRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, d.id);
      if (cur.status !== "draft") throw new UserError("Only draft orders can be changed.");
      order = await updateRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, d.id, { outlet_id: d.outletId, supplier_id: d.supplierId, expected_date: d.expectedDate ?? null, note: d.note || null, tags: JSON.stringify(d.tags ?? {}) });
    } else {
      order = await insertRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, {
        outlet_id: d.outletId,
        number: await nextNumber(tx, ctx.tenantId, "purchase.order", "PO"),
        supplier_id: d.supplierId,
        expected_date: d.expectedDate ?? null,
        note: d.note || null,
        tags: JSON.stringify(d.tags ?? {}),
        created_by: ctx.userId,
      });
    }
    await replaceLines(tx, ctx, order.id, d.lines);
    await recompute(tx, order.id);
    return getRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, order.id);
  }).catch(friendly);
}

export async function getPurchaseOrder(ctx: Ctx, id: string): Promise<PurchaseOrderView> {
  return withTenant(ctx.tenantId, (tx) => getPurchaseOrderTx(tx, ctx, id));
}

export async function getPurchaseOrderTx(tx: Tx, ctx: Ctx, id: string): Promise<PurchaseOrderView> {
  const order = (await redactRows(tx, ctx, ORDER, [await getRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, id)]))[0]!;
  const sup = await tx.query("SELECT name FROM party WHERE id = $1", [order.supplier_id]);
  const lines = await tx.query(
    `SELECT l.id, l.order_id, l.seq, l.product_id, p.sku, p.name AS product_name, p.kind, l.description,
            l.qty::text AS qty, l.unit_cost::text AS unit_cost, l.tax_rate::text AS tax_rate,
            l.line_subtotal::text AS line_subtotal, l.tax_amount::text AS tax_amount,
            l.qty_received::text AS qty_received, l.qty_billed::text AS qty_billed
       FROM purchase_line l JOIN product p ON p.id = l.product_id WHERE l.order_id = $1 ORDER BY l.seq`,
    [id],
  );
  return { ...order, supplier_name: sup.rows[0]?.name ?? "", lines: lines.rows };
}

export interface PurchaseListRow extends PurchaseOrder {
  supplier_name: string;
}

export async function listPurchaseOrders(
  ctx: Ctx,
  f: { status?: PurchaseStatus; statuses?: PurchaseStatus[]; q?: string; page?: number; pageSize?: number } = {},
): Promise<{ rows: PurchaseListRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.status) extra.push(`o.status = $${params.push(f.status)}`);
    if (f.statuses?.length) extra.push(`o.status = ANY($${params.push(f.statuses)}::text[])`);
    if (f.q?.trim()) {
      const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      extra.push(`(o.number ILIKE ${p} OR s.name ILIKE ${p})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const offset = ((f.page ?? 1) - 1) * size;
    const base = `FROM (SELECT * FROM purchase_order WHERE ${scope.sql}) o JOIN party s ON s.id = o.supplier_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}`;
    const rows = await tx.query(
      `SELECT o.id, o.outlet_id, o.number, o.supplier_id, o.status, o.order_date::text AS order_date, o.expected_date::text AS expected_date, o.note,
              o.subtotal::text AS subtotal, o.tax_total::text AS tax_total, o.total::text AS total, o.created_by, o.confirmed_at, s.name AS supplier_name
         ${base} ORDER BY o.created_at DESC, o.id LIMIT ${size} OFFSET ${offset}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n ${base}`, params);
    return { rows: await redactRows(tx, ctx, ORDER, rows.rows), total: total.rows[0].n };
  });
}

/** A manager commits the company to the order. */
export async function confirmPurchaseOrder(ctx: Ctx, id: string): Promise<PurchaseOrder> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, id);
    await assertCanActAt(tx, ctx, catalogue, ORDER, "confirm", o.outlet_id);
    if (o.status !== "draft") throw new UserError("Only draft orders can be confirmed.");
    const n = await tx.query("SELECT count(*)::int AS n FROM purchase_line WHERE order_id = $1", [id]);
    if (n.rows[0].n === 0) throw new UserError("Add at least one line first.");
    await loadSupplier(tx, ctx, o.supplier_id);
    await emit(tx, ctx, "approval.check", { entity: "purchase.order", recordId: id, action: "confirm", amount: o.total, summary: `Purchase order ${o.number}` });
    const r = await tx.query("UPDATE purchase_order SET status = 'confirmed', confirmed_at = now(), updated_at = now() WHERE id = $1 RETURNING id", [id]);
    return getRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, r.rows[0].id);
  }).catch(friendly);
}

/** Withdraw a confirmed order, as long as nothing has been received or billed against it. */
export async function cancelPurchaseOrder(ctx: Ctx, id: string): Promise<PurchaseOrder> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, id);
    await assertCanActAt(tx, ctx, catalogue, ORDER, "cancel", o.outlet_id);
    if (o.status === "cancelled") throw new UserError("This order is already cancelled.");
    if (o.status === "done" || o.status === "received") throw new UserError("Goods have already been received, so this order can't be cancelled.");
    const used = await tx.query("SELECT 1 FROM purchase_line WHERE order_id = $1 AND (qty_received > 0 OR qty_billed > 0) LIMIT 1", [id]);
    if (used.rowCount) throw new UserError("Goods have already been received or billed against this order, so it can't be cancelled.");
    await tx.query("UPDATE purchase_order SET status = 'cancelled', updated_at = now() WHERE id = $1", [id]);
    return getRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, id);
  }).catch(friendly);
}

export async function deletePurchaseOrder(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<PurchaseOrder>(tx, ctx, catalogue, ORDER, id);
    if (o.status !== "draft") throw new UserError("Only draft orders can be deleted. Cancel it instead.");
    await deleteRow(tx, ctx, catalogue, ORDER, id);
  }).catch(friendly);
}

/**
 * Work out where an order stands from its lines: confirmed, received (every stocked line fully received) or done
 * (also fully billed). Called by glue modules after they change received or billed quantities.
 */
export async function refreshPurchaseStatus(tx: Tx, orderId: string): Promise<void> {
  await tx.query(
    `UPDATE purchase_order o SET updated_at = now(), status =
        CASE WHEN s.received AND s.billed THEN 'done' WHEN s.received THEN 'received' ELSE 'confirmed' END
       FROM (SELECT bool_and(CASE WHEN p.kind = 'goods' THEN l.qty_received >= l.qty ELSE true END) AS received,
                    bool_and(l.qty_billed >= l.qty) AS billed
               FROM purchase_line l JOIN product p ON p.id = l.product_id WHERE l.order_id = $1) s
      WHERE o.id = $1 AND o.status IN ('confirmed', 'received', 'done')`,
    [orderId],
  );
}

// ---------------------------------------------------------------- vendor prices

const VENDOR = "purchase.vendorprice";
export interface VendorPrice { id: string; supplier_id: string; supplier_name: string; product_id: string; product_name: string; sku: string; min_qty: string; price: string; lead_days: number }

/** Say what a supplier charges for a product (from a minimum quantity). Saying it again for the same supplier, product and quantity replaces it. */
export async function setVendorPrice(ctx: Ctx, input: { supplierId: string; productId: string; minQty?: string; price: string; leadDays?: number }): Promise<void> {
  const d = check(z.object({ supplierId: uuid("Choose a supplier."), productId: uuid("Choose a product."), minQty: quantity.default("1"), price: unitPrice, leadDays: z.number().int().min(0).max(365).default(0) }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, VENDOR, "create");
    const sup = await tx.query("SELECT 1 FROM party WHERE id = $1 AND is_supplier AND is_active", [d.supplierId]);
    if (!sup.rowCount) throw new UserError("That isn't an active supplier.");
    await tx.query(
      "INSERT INTO vendor_price (tenant_id, supplier_id, product_id, min_qty, price, lead_days) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (tenant_id, supplier_id, product_id, min_qty) DO UPDATE SET price = EXCLUDED.price, lead_days = EXCLUDED.lead_days",
      [ctx.tenantId, d.supplierId, d.productId, d.minQty, d.price, d.leadDays],
    );
  });
}

export async function removeVendorPrice(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, VENDOR, "delete");
    await tx.query("DELETE FROM vendor_price WHERE id = $1", [id]);
  });
}

export async function listVendorPrices(ctx: Ctx, productId?: string): Promise<VendorPrice[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, VENDOR, "read");
    return (
      await tx.query(
        `SELECT v.id, v.supplier_id, s.name AS supplier_name, v.product_id, p.name AS product_name, p.sku, v.min_qty::text, v.price::text, v.lead_days
           FROM vendor_price v JOIN party s ON s.id = v.supplier_id JOIN product p ON p.id = v.product_id
          WHERE ($1::uuid IS NULL OR v.product_id = $1) ORDER BY p.name, s.name, v.min_qty`,
        [productId ?? null],
      )
    ).rows;
  });
}

export type PurchaseReportBy = "month" | "buyer" | "product" | "supplier";
export interface PurchaseReportRow { key: string; label: string; orders: number; qty: string | null; net: string }

/** Firm orders (confirmed, received, done) added up by one dimension, biggest first (by month: newest first). `days` limits to recent orders. */
export async function purchaseReport(ctx: Ctx, f: { by: PurchaseReportBy; days?: number }): Promise<PurchaseReportRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `AND o.order_date > current_date - $${params.push(f.days)}::int` : "";
    const base = `FROM (SELECT * FROM purchase_order WHERE ${scope.sql}) o`;
    const where = `WHERE o.status IN ('confirmed','received','done') ${recent}`;
    let sql: string;
    if (f.by === "product") {
      sql = `SELECT p.id::text AS key, p.name AS label, count(DISTINCT o.id)::int AS orders, sum(pl.qty)::text AS qty, coalesce(sum(pl.line_subtotal), 0)::numeric(20,2)::text AS net
               ${base} JOIN purchase_line pl ON pl.order_id = o.id JOIN product p ON p.id = pl.product_id ${where} GROUP BY p.id, p.name ORDER BY sum(pl.line_subtotal) DESC`;
    } else if (f.by === "supplier") {
      sql = `SELECT s.id::text AS key, s.name AS label, count(*)::int AS orders, NULL::text AS qty, coalesce(sum(o.subtotal), 0)::numeric(20,2)::text AS net
               ${base} JOIN party s ON s.id = o.supplier_id ${where} GROUP BY s.id, s.name ORDER BY sum(o.subtotal) DESC`;
    } else if (f.by === "buyer") {
      sql = `SELECT u.id::text AS key, u.name AS label, count(*)::int AS orders, NULL::text AS qty, coalesce(sum(o.subtotal), 0)::numeric(20,2)::text AS net
               ${base} JOIN app_user u ON u.id = o.created_by ${where} GROUP BY u.id, u.name ORDER BY sum(o.subtotal) DESC`;
    } else {
      sql = `SELECT to_char(o.order_date, 'YYYY-MM') AS key, to_char(o.order_date, 'YYYY-MM') AS label, count(*)::int AS orders, NULL::text AS qty, coalesce(sum(o.subtotal), 0)::numeric(20,2)::text AS net
               ${base} ${where} GROUP BY 1 ORDER BY 1 DESC`;
    }
    const { rows } = await tx.query(sql, params);
    return rows as PurchaseReportRow[];
  });
}
