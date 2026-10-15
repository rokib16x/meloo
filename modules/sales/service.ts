import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, isoDate, percent, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode } from "@/platform/errors";
import { assertCan, assertCanActAt, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import type { Party } from "../contacts/service";
import type { Product } from "../catalog/service";

const ORDER = "sales.order";

export type SalesStatus = "draft" | "confirmed" | "delivered" | "done" | "cancelled";

export interface SalesOrder {
  id: string;
  outlet_id: string;
  number: string;
  customer_id: string;
  status: SalesStatus;
  order_date: string;
  valid_until: string | null;
  note: string | null;
  subtotal: string;
  tax_total: string;
  total: string;
  created_by: string;
  confirmed_at: string | null;
  tags: Record<string, string>;
}
export interface SalesLine {
  id: string;
  order_id: string;
  seq: number;
  product_id: string;
  sku: string;
  product_name: string;
  kind: "goods" | "service";
  description: string | null;
  qty: string;
  unit_price: string;
  discount_pct: string;
  tax_rate: string;
  line_subtotal: string;
  tax_amount: string;
  qty_delivered: string;
  qty_invoiced: string;
}
export interface SalesOrderView extends SalesOrder {
  customer_name: string;
  lines: SalesLine[];
}

const lineInput = z.object({
  productId: uuid("Choose a product for every line."),
  description: z.string().trim().max(300).optional(),
  qty: quantity,
  unitPrice: unitPrice,
  discountPct: percent.default("0"),
  taxRate: percent.default("0"),
});
const orderInput = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  outletId: uuid("Choose the outlet this sale is for."),
  customerId: uuid("Choose a customer."),
  validUntil: isoDate.optional().or(z.literal("").transform(() => undefined)),
  note: z.string().trim().max(2000).optional(),
  tags: z.record(z.string().uuid(), z.string().uuid()).optional(),
  lines: z.array(lineInput).min(1, "Add at least one line.").max(200),
});
export type SalesOrderInput = z.input<typeof orderInput>;

function friendly(err: unknown): never {
  const msg = String((err as Error).message ?? "");
  if (pgCode(err) === "23514" && msg.includes("not a draft")) throw new UserError("Only quotes (drafts) can be changed.");
  if (pgCode(err) === "23514" && msg.includes("only drafts")) throw new UserError("Only quotes (drafts) can be deleted. Cancel the order instead.");
  throw err;
}

async function recompute(tx: Tx, orderId: string): Promise<void> {
  await tx.query(
    `UPDATE sales_order o SET subtotal = t.s, tax_total = t.x, total = t.s + t.x, updated_at = now()
       FROM (SELECT COALESCE(sum(line_subtotal), 0) AS s, COALESCE(sum(tax_amount), 0) AS x FROM sales_line WHERE order_id = $1) t
      WHERE o.id = $1`,
    [orderId],
  );
}

async function loadCustomer(tx: Tx, ctx: Ctx, id: string): Promise<Party> {
  const p = await getRow<Party>(tx, ctx, catalogue, "contacts.party", id).catch(() => {
    throw new UserError("That customer doesn't exist or you can't use it.");
  });
  if (!p.is_customer) throw new UserError(`${p.name} isn't marked as a customer. Edit the contact first.`);
  if (!p.is_active) throw new UserError(`${p.name} is inactive.`);
  return p;
}

/** Create a quote (draft order), or replace the contents of an existing one. Discounts need the `discount` permission. */
export async function saveSalesOrder(ctx: Ctx, raw: SalesOrderInput): Promise<SalesOrder> {
  const d = check(orderInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await loadCustomer(tx, ctx, d.customerId);
    if (d.lines.some((l) => Number(l.discountPct) > 0) && !(await canActAt(tx, ctx, catalogue, ORDER, "discount", d.outletId))) {
      throw new UserError("You don't have permission to give discounts. Ask a sales manager.");
    }
    let order: SalesOrder;
    if (d.id) {
      const cur = await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, d.id);
      if (cur.status !== "draft") throw new UserError("Only quotes (drafts) can be changed.");
      order = await updateRow<SalesOrder>(tx, ctx, catalogue, ORDER, d.id, { outlet_id: d.outletId, customer_id: d.customerId, valid_until: d.validUntil ?? null, note: d.note || null, tags: JSON.stringify(d.tags ?? {}) });
    } else {
      order = await insertRow<SalesOrder>(tx, ctx, catalogue, ORDER, {
        outlet_id: d.outletId,
        number: await nextNumber(tx, ctx.tenantId, "sales.order", "SO"),
        customer_id: d.customerId,
        valid_until: d.validUntil ?? null,
        note: d.note || null,
        tags: JSON.stringify(d.tags ?? {}),
        created_by: ctx.userId,
      });
    }
    await tx.query("DELETE FROM sales_line WHERE order_id = $1", [order.id]);
    let seq = 0;
    for (const l of d.lines) {
      await getRow<Product>(tx, ctx, catalogue, "catalog.product", l.productId).catch(() => {
        throw new UserError("One of the products doesn't exist or you can't use it.");
      });
      await tx.query(
        "INSERT INTO sales_line (tenant_id, order_id, seq, product_id, description, qty, unit_price, discount_pct, tax_rate) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [ctx.tenantId, order.id, ++seq, l.productId, l.description || null, l.qty, l.unitPrice, l.discountPct, l.taxRate],
      );
    }
    await recompute(tx, order.id);
    return getRow<SalesOrder>(tx, ctx, catalogue, ORDER, order.id);
  }).catch(friendly);
}

export const getSalesOrder = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => getSalesOrderTx(tx, ctx, id));

export async function getSalesOrderTx(tx: Tx, ctx: Ctx, id: string): Promise<SalesOrderView> {
  const order = await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
  const c = await tx.query("SELECT name FROM party WHERE id = $1", [order.customer_id]);
  const lines = await tx.query(
    `SELECT l.id, l.order_id, l.seq, l.product_id, p.sku, p.name AS product_name, p.kind, l.description,
            l.qty::text AS qty, l.unit_price::text AS unit_price, l.discount_pct::text AS discount_pct, l.tax_rate::text AS tax_rate,
            l.line_subtotal::text AS line_subtotal, l.tax_amount::text AS tax_amount,
            l.qty_delivered::text AS qty_delivered, l.qty_invoiced::text AS qty_invoiced
       FROM sales_line l JOIN product p ON p.id = l.product_id WHERE l.order_id = $1 ORDER BY l.seq`,
    [id],
  );
  return { ...order, customer_name: c.rows[0]?.name ?? "", lines: lines.rows };
}

export interface SalesListRow extends SalesOrder {
  customer_name: string;
}

export async function listSalesOrders(ctx: Ctx, f: { status?: SalesStatus; q?: string; page?: number; pageSize?: number } = {}): Promise<{ rows: SalesListRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.status) extra.push(`o.status = $${params.push(f.status)}`);
    if (f.q?.trim()) {
      const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      extra.push(`(o.number ILIKE ${p} OR c.name ILIKE ${p})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const offset = ((f.page ?? 1) - 1) * size;
    const base = `FROM (SELECT * FROM sales_order WHERE ${scope.sql}) o JOIN party c ON c.id = o.customer_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}`;
    const rows = await tx.query(
      `SELECT o.id, o.outlet_id, o.number, o.customer_id, o.status, o.order_date::text AS order_date, o.valid_until::text AS valid_until, o.note,
              o.subtotal::text AS subtotal, o.tax_total::text AS tax_total, o.total::text AS total, o.created_by, o.confirmed_at, c.name AS customer_name
         ${base} ORDER BY o.created_at DESC, o.id LIMIT ${size} OFFSET ${offset}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n ${base}`, params);
    return { rows: rows.rows, total: total.rows[0].n };
  });
}

/** The customer said yes: the quote becomes an order. Service lines count as delivered straight away. */
export async function confirmSalesOrder(ctx: Ctx, id: string): Promise<SalesOrder> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
    await assertCanActAt(tx, ctx, catalogue, ORDER, "confirm", o.outlet_id);
    if (o.status !== "draft") throw new UserError("Only quotes (drafts) can be confirmed.");
    if (o.valid_until && o.valid_until < new Date().toISOString().slice(0, 10)) throw new UserError(`This quote expired on ${o.valid_until}. Make a new quote or extend the date.`);
    const n = await tx.query("SELECT count(*)::int AS n FROM sales_line WHERE order_id = $1", [id]);
    if (n.rows[0].n === 0) throw new UserError("Add at least one line first.");
    await loadCustomer(tx, ctx, o.customer_id);
    await emit(tx, ctx, "approval.check", { entity: "sales.order", recordId: id, action: "confirm", amount: o.total, summary: `Sales order ${o.number}` });
    await tx.query("UPDATE sales_order SET status = 'confirmed', confirmed_at = now(), updated_at = now() WHERE id = $1", [id]);
    await tx.query("UPDATE sales_line l SET qty_delivered = l.qty FROM product p WHERE l.order_id = $1 AND p.id = l.product_id AND p.kind = 'service'", [id]);
    await refreshSalesStatus(tx, id);
    return getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
  }).catch(friendly);
}

export async function cancelSalesOrder(ctx: Ctx, id: string): Promise<SalesOrder> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
    await assertCanActAt(tx, ctx, catalogue, ORDER, "cancel", o.outlet_id);
    if (o.status === "cancelled") throw new UserError("This order is already cancelled.");
    const used = await tx.query(
      `SELECT 1 FROM sales_line l JOIN product p ON p.id = l.product_id
        WHERE l.order_id = $1 AND (l.qty_invoiced > 0 OR (p.kind = 'goods' AND l.qty_delivered > 0)) LIMIT 1`,
      [id],
    );
    if (used.rowCount) throw new UserError("Goods have already been delivered or invoiced on this order, so it can't be cancelled.");
    await tx.query("UPDATE sales_order SET status = 'cancelled', updated_at = now() WHERE id = $1", [id]);
    return getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
  }).catch(friendly);
}

export async function deleteSalesOrder(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
    if (o.status !== "draft") throw new UserError("Only quotes (drafts) can be deleted. Cancel the order instead.");
    await deleteRow(tx, ctx, catalogue, ORDER, id);
  }).catch(friendly);
}

/**
 * Where does the order stand? confirmed -> delivered (all goods out) -> done (also fully invoiced).
 * Glue modules call this after they change delivered or invoiced quantities.
 */
export async function refreshSalesStatus(tx: Tx, orderId: string): Promise<void> {
  await tx.query(
    `UPDATE sales_order o SET updated_at = now(), status =
        CASE WHEN s.delivered AND s.invoiced THEN 'done' WHEN s.delivered THEN 'delivered' ELSE 'confirmed' END
       FROM (SELECT bool_and(l.qty_delivered >= l.qty) AS delivered, bool_and(l.qty_invoiced >= l.qty) AS invoiced
               FROM sales_line l WHERE l.order_id = $1) s
      WHERE o.id = $1 AND o.status IN ('confirmed', 'delivered', 'done')`,
    [orderId],
  );
}
