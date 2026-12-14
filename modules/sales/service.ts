import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, isoDate, percent, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, pgCode } from "@/platform/errors";
import { assertCan, assertCanActAt, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { redactRows } from "@/platform/security/fields";
import { catalogue } from "../index";
import { checkCreditTx } from "./credit";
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
  is_optional: boolean;
}
export interface SalesLabel { id: string; kind: "section" | "note"; text: string; before: number }
export interface SalesOrderView extends SalesOrder {
  customer_name: string;
  lines: SalesLine[];
  /** Section headings and notes shown between the lines. */
  labels: SalesLabel[];
}

const lineInput = z.object({
  productId: uuid("Choose a product for every line."),
  description: z.string().trim().max(300).optional(),
  qty: quantity,
  /** Left out, the price comes from the product and any price list or promotion that applies to this customer. */
  unitPrice: unitPrice.optional(),
  discountPct: percent.default("0"),
  taxRate: percent.default("0"),
  /** Offered to the customer, but not counted in the total until it is chosen. */
  optional: z.boolean().default(false),
});
const orderInput = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  outletId: uuid("Choose the outlet this sale is for."),
  customerId: uuid("Choose a customer."),
  validUntil: isoDate.optional().or(z.literal("").transform(() => undefined)),
  note: z.string().trim().max(2000).optional(),
  tags: z.record(z.string().uuid(), z.string().uuid()).optional(),
  lines: z.array(lineInput).min(1, "Add at least one line.").max(200),
  labels: z.array(z.object({ kind: z.enum(["section", "note"]), text: z.string().trim().min(1).max(500), before: z.number().int().min(0).max(200) })).max(100).default([]),
});
export type SalesOrderInput = z.input<typeof orderInput>;

/** Offered to packs (price lists, promotions) when a line has no price of its own: each handler may lower the price. */
export interface SalesPricePayload { customerId: string; lines: { productId: string; qty: string; price: string; fixed: boolean }[] }

function friendly(err: unknown): never {
  const msg = String((err as Error).message ?? "");
  if (pgCode(err) === "23514" && msg.includes("not a draft")) throw new UserError("Only quotes (drafts) can be changed.");
  if (pgCode(err) === "23514" && msg.includes("only drafts")) throw new UserError("Only quotes (drafts) can be deleted. Cancel the order instead.");
  throw err;
}

async function recompute(tx: Tx, orderId: string): Promise<void> {
  await tx.query(
    `UPDATE sales_order o SET subtotal = t.s, tax_total = t.x, total = t.s + t.x, updated_at = now()
       FROM (SELECT COALESCE(sum(line_subtotal), 0) AS s, COALESCE(sum(tax_amount), 0) AS x FROM sales_line WHERE order_id = $1 AND NOT is_optional) t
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
    const products: Product[] = [];
    for (const l of d.lines) {
      products.push(
        await getRow<Product>(tx, ctx, catalogue, "catalog.product", l.productId).catch(() => {
          throw new UserError("One of the products doesn't exist or you can't use it.");
        }),
      );
    }
    const priced: SalesPricePayload = { customerId: d.customerId, lines: d.lines.map((l, i) => ({ productId: l.productId, qty: l.qty, price: l.unitPrice ?? products[i]!.sale_price, fixed: l.unitPrice !== undefined })) };
    await emit<SalesPricePayload>(tx, ctx, "sales.price", priced);
    let seq = 0;
    for (const [i, l] of d.lines.entries()) {
      await tx.query(
        "INSERT INTO sales_line (tenant_id, order_id, seq, product_id, description, qty, unit_price, discount_pct, tax_rate, is_optional) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [ctx.tenantId, order.id, ++seq, l.productId, l.description || null, l.qty, priced.lines[i]!.price, l.discountPct, l.taxRate, l.optional],
      );
    }
    await tx.query("DELETE FROM sales_line_label WHERE order_id = $1", [order.id]);
    for (const [i, lb] of d.labels.entries()) {
      await tx.query("INSERT INTO sales_line_label (tenant_id, order_id, kind, text, before, seq) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, order.id, lb.kind, lb.text, Math.min(lb.before, d.lines.length), i + 1]);
    }
    if (d.lines.every((l) => l.optional)) throw new UserError("At least one line must be a firm one; optional lines are extras on top.");
    await recompute(tx, order.id);
    return getRow<SalesOrder>(tx, ctx, catalogue, ORDER, order.id);
  }).catch(friendly);
}

export const getSalesOrder = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => getSalesOrderTx(tx, ctx, id));

export async function getSalesOrderTx(tx: Tx, ctx: Ctx, id: string): Promise<SalesOrderView> {
  const order = (await redactRows(tx, ctx, ORDER, [await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id)]))[0]!;
  const c = await tx.query("SELECT name FROM party WHERE id = $1", [order.customer_id]);
  const lines = await tx.query(
    `SELECT l.id, l.order_id, l.seq, l.product_id, p.sku, p.name AS product_name, p.kind, l.description,
            l.qty::text AS qty, l.unit_price::text AS unit_price, l.discount_pct::text AS discount_pct, l.tax_rate::text AS tax_rate,
            l.line_subtotal::text AS line_subtotal, l.tax_amount::text AS tax_amount,
            l.qty_delivered::text AS qty_delivered, l.qty_invoiced::text AS qty_invoiced, l.is_optional
       FROM sales_line l JOIN product p ON p.id = l.product_id WHERE l.order_id = $1 ORDER BY l.seq`,
    [id],
  );
  const labels = await tx.query("SELECT id, kind, text, before FROM sales_line_label WHERE order_id = $1 ORDER BY seq", [id]);
  return { ...order, customer_name: c.rows[0]?.name ?? "", lines: lines.rows, labels: labels.rows };
}

export interface SalesListRow extends SalesOrder {
  customer_name: string;
}

/** What a list of orders can be narrowed by, beyond status: free text, text per field, and an order-date range. */
export interface OrderSearch {
  statuses?: SalesStatus[];
  q?: string;
  /** Text per field; several values in one field are OR-ed. */
  number?: string[];
  customer?: string[];
  product?: string[];
  /** Order date from (inclusive) and to (exclusive), ISO dates. */
  orderDate?: { from: string; to: string };
}

const like = (v: string) => `%${v.trim().replace(/[\\%_]/g, "\\$&")}%`;

/** SQL conditions for an order search, against `o` (sales_order) and `c` (party). Values travel as parameters. */
function orderFilters(f: OrderSearch, params: unknown[]): string[] {
  const out: string[] = [];
  const anyLike = (vals: string[] | undefined, sql: (p: string) => string) => {
    const v = (vals ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 10);
    if (v.length) out.push(`(${v.map((x) => sql(`$${params.push(like(x))}`)).join(" OR ")})`);
  };
  if (f.statuses?.length) out.push(`o.status = ANY($${params.push(f.statuses)}::text[])`);
  if (f.q?.trim()) { const p = `$${params.push(like(f.q))}`; out.push(`(o.number ILIKE ${p} OR c.name ILIKE ${p})`); }
  anyLike(f.number, (p) => `o.number ILIKE ${p}`);
  anyLike(f.customer, (p) => `c.name ILIKE ${p}`);
  anyLike(f.product, (p) => `EXISTS (SELECT 1 FROM sales_line l JOIN product pr ON pr.tenant_id = l.tenant_id AND pr.id = l.product_id WHERE l.tenant_id = o.tenant_id AND l.order_id = o.id AND (pr.name ILIKE ${p} OR l.description ILIKE ${p}))`);
  if (f.orderDate) out.push(`o.order_date >= $${params.push(f.orderDate.from)}::date AND o.order_date < $${params.push(f.orderDate.to)}::date`);
  return out;
}

export async function listSalesOrders(ctx: Ctx, f: OrderSearch & { status?: SalesStatus; page?: number; pageSize?: number } = {}): Promise<{ rows: SalesListRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.status) extra.push(`o.status = $${params.push(f.status)}`);
    extra.push(...orderFilters(f, params));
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
    return { rows: await redactRows(tx, ctx, ORDER, rows.rows), total: total.rows[0].n };
  });
}

/** The customer said yes: the quote becomes an order. Service lines count as delivered straight away. */
export async function confirmSalesOrder(ctx: Ctx, id: string): Promise<SalesOrder> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
    await assertCanActAt(tx, ctx, catalogue, ORDER, "confirm", o.outlet_id);
    if (o.status !== "draft") throw new UserError("Only quotes (drafts) can be confirmed.");
    if (o.valid_until && o.valid_until < new Date().toISOString().slice(0, 10)) throw new UserError(`This quote expired on ${o.valid_until}. Make a new quote or extend the date.`);
    // Whatever the customer didn't choose is dropped, so the order is exactly what they agreed to.
    await tx.query("DELETE FROM sales_line WHERE order_id = $1 AND is_optional", [id]);
    await recompute(tx, id);
    const n = await tx.query("SELECT count(*)::int AS n FROM sales_line WHERE order_id = $1", [id]);
    if (n.rows[0].n === 0) throw new UserError("Add at least one line first.");
    await loadCustomer(tx, ctx, o.customer_id);
    const fresh = await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
    const creditNote = await checkCreditTx(tx, o.customer_id, fresh.total);
    // Remember what each line cost now, while the order is still a draft, so margins stay true when costs change later.
    await tx.query("UPDATE sales_line l SET unit_cost = p.cost FROM product p WHERE l.order_id = $1 AND p.id = l.product_id", [id]);
    await emit(tx, ctx, "approval.check", { entity: "sales.order", recordId: id, action: "confirm", amount: o.total, summary: `Sales order ${o.number}` });
    await tx.query("UPDATE sales_order SET status = 'confirmed', confirmed_at = now(), updated_at = now() WHERE id = $1", [id]);
    await tx.query("UPDATE sales_line l SET qty_delivered = l.qty FROM product p WHERE l.order_id = $1 AND p.id = l.product_id AND p.kind = 'service'", [id]);
    await refreshSalesStatus(tx, id);
    if (creditNote) await tx.query("INSERT INTO record_note (tenant_id, entity, record_id, body, author_id) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, ORDER, id, `Over the credit limit: ${creditNote}`, ctx.userId]);
    return getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
  }).catch(friendly);
}

export interface OrderMargin { cost: string; revenue: string; margin: string; marginPct: string | null }

/** What an order earned over what its goods cost when it was confirmed. Only for people who may see costs; everyone else gets nothing. */
export async function orderMargin(ctx: Ctx, id: string): Promise<OrderMargin | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, id);
    if (!(await canActAt(tx, ctx, catalogue, "inventory.move", "view_cost", null))) return null;
    const r = await tx.query(
      `SELECT COALESCE(sum(round(l.qty * l.unit_cost, 2)), 0)::numeric(20,2)::text AS cost, COALESCE(sum(l.line_subtotal), 0)::numeric(20,2)::text AS revenue,
              (COALESCE(sum(l.line_subtotal), 0) - COALESCE(sum(round(l.qty * l.unit_cost, 2)), 0))::numeric(20,2)::text AS margin,
              CASE WHEN COALESCE(sum(l.line_subtotal), 0) > 0 THEN round((COALESCE(sum(l.line_subtotal), 0) - COALESCE(sum(round(l.qty * l.unit_cost, 2)), 0)) * 100 / sum(l.line_subtotal), 1)::text END AS pct
         FROM sales_line l WHERE l.order_id = $1 AND NOT l.is_optional AND l.unit_cost IS NOT NULL`,
      [id],
    );
    const x = r.rows[0];
    return { cost: x.cost, revenue: x.revenue, margin: x.margin, marginPct: x.pct };
  });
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


/** The customer chose an optional line: it becomes a firm line and counts in the total. Only on a quote. */
export async function chooseOptionalLine(ctx: Ctx, lineId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const l = (await tx.query("SELECT order_id FROM sales_line WHERE id = $1 AND is_optional", [lineId])).rows[0];
    if (!l) throw new UserError("That line isn't an optional one.");
    const o = await getRow<SalesOrder>(tx, ctx, catalogue, ORDER, l.order_id as string);
    await assertRowWrite(tx, ctx, o);
    if (o.status !== "draft") throw new UserError("Only quotes (drafts) can be changed.");
    await tx.query("UPDATE sales_line SET is_optional = false WHERE id = $1", [lineId]);
    await recompute(tx, o.id);
  }).catch(friendly);
}

async function assertRowWrite(tx: Tx, ctx: Ctx, o: SalesOrder): Promise<void> {
  await updateRow<SalesOrder>(tx, ctx, catalogue, ORDER, o.id, { note: o.note }, { locked: "ignore" }); // throws if the person may not change this quote
}

// ---------------------------------------------------------------- quotation templates

const TEMPLATE = "sales.template";
export interface SalesTemplate { id: string; name: string; validity_days: number | null; note: string | null; lines: { productId: string; qty: string; discountPct?: string; taxRate?: string; optional?: boolean }[] }

export async function saveTemplateFromQuote(ctx: Ctx, orderId: string, input: { name: string; validityDays?: number }): Promise<void> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").max(80), validityDays: z.number().int().min(1).max(365).optional() }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TEMPLATE, "create");
    const order = await getSalesOrderTx(tx, ctx, orderId);
    const lines = order.lines.map((l) => ({ productId: l.product_id, qty: String(Number(l.qty)), discountPct: String(Number(l.discount_pct)), taxRate: String(Number(l.tax_rate)), optional: l.is_optional }));
    await tx.query("INSERT INTO sales_template (tenant_id, name, validity_days, note, lines, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, d.name, d.validityDays ?? null, order.note, JSON.stringify(lines), ctx.userId]);
  }).catch((e) => {
    if (pgCode(e) === "23505") throw new UserError("A template with that name already exists.");
    throw e;
  });
}

export async function listSalesTemplates(ctx: Ctx): Promise<SalesTemplate[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TEMPLATE, "read");
    return (await tx.query("SELECT id, name, validity_days, note, lines FROM sales_template ORDER BY name")).rows;
  });
}

export async function deleteSalesTemplate(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TEMPLATE, "delete");
    await tx.query("DELETE FROM sales_template WHERE id = $1", [id]);
  });
}

/** A new quote from a template: the same lines, priced today for this customer, valid for the template's number of days. */
export async function quoteFromTemplate(ctx: Ctx, input: { templateId: string; customerId: string; outletId: string }): Promise<SalesOrder> {
  const t = (await listSalesTemplates(ctx)).find((x) => x.id === input.templateId);
  if (!t) throw new UserError("That template doesn't exist.");
  const validUntil = t.validity_days ? new Date(Date.now() + t.validity_days * 86400000).toISOString().slice(0, 10) : undefined;
  return saveSalesOrder(ctx, { outletId: input.outletId, customerId: input.customerId, validUntil, note: t.note ?? undefined, lines: t.lines.map((l) => ({ productId: l.productId, qty: l.qty, discountPct: l.discountPct ?? "0", taxRate: l.taxRate ?? "0", optional: l.optional ?? false })) });
}

export type SalesGroup = "status" | "customer" | "month";
export interface SalesSummaryRow { key: string; label: string; count: number; total: string }

/** Orders added up per status, customer or month, for the grouped list and the graph. Totals are summed in the database. */
export async function salesSummary(ctx: Ctx, f: OrderSearch & { groupBy: SalesGroup }): Promise<SalesSummaryRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    extra.push(...orderFilters(f, params));
    const key = f.groupBy === "status" ? "o.status" : f.groupBy === "customer" ? "c.name" : "to_char(o.order_date, 'YYYY-MM')";
    const r = await tx.query(
      `SELECT ${key} AS key, count(*)::int AS count, COALESCE(sum(o.total), 0)::numeric(20,2)::text AS total
         FROM (SELECT * FROM sales_order WHERE ${scope.sql}) o JOIN party c ON c.id = o.customer_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}
        GROUP BY 1 ORDER BY ${f.groupBy === "month" ? "1 DESC" : "sum(o.total) DESC"} LIMIT 60`,
      params,
    );
    return r.rows.map((x) => ({ key: x.key, label: x.key, count: x.count, total: x.total }));
  });
}

export interface PivotCell { row: string | null; col: string | null; count: number; total: string }

/**
 * Orders cross-tabulated: one dimension down the side, another across the top, with the row, column and grand totals.
 * All adding happens in the database (GROUPING SETS), so no money is ever summed in JavaScript. A null row or column marks a total.
 */
export async function salesPivot(ctx: Ctx, f: OrderSearch & { rows: SalesGroup; cols: SalesGroup }): Promise<PivotCell[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    extra.push(...orderFilters(f, params));
    const dim = (g: SalesGroup) => (g === "status" ? "o.status" : g === "customer" ? "c.name" : "to_char(o.order_date, 'YYYY-MM')");
    const r = await tx.query(
      `SELECT ${dim(f.rows)} AS r, ${dim(f.cols)} AS c, count(*)::int AS count, COALESCE(sum(o.total), 0)::numeric(20,2)::text AS total
         FROM (SELECT * FROM sales_order WHERE ${scope.sql}) o JOIN party c ON c.id = o.customer_id ${extra.length ? "WHERE " + extra.join(" AND ") : ""}
        GROUP BY GROUPING SETS ((${dim(f.rows)}, ${dim(f.cols)}), (${dim(f.rows)}), (${dim(f.cols)}), ())`,
      params,
    );
    return r.rows.map((x) => ({ row: x.r, col: x.c, count: x.count, total: x.total }));
  });
}

export interface SalesStats {
  toConfirm: number;
  toDeliver: number;
  toInvoice: number;
  /** Firm orders in the last 30 days, and the 30 days before that. */
  orders: number;
  ordersBefore: number;
  revenue: string;
  revenueBefore: string;
  /** Change in revenue against the previous 30 days, in percent; null when there was none before. */
  revenueChange: string | null;
}

/** The figures above the quotation list: what needs doing next, and how the last 30 days compare with the 30 before. */
export async function salesStats(ctx: Ctx): Promise<SalesStats> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const r = await tx.query(
      `SELECT count(*) FILTER (WHERE status = 'draft')::int AS to_confirm,
              count(*) FILTER (WHERE status = 'confirmed')::int AS to_deliver,
              count(*) FILTER (WHERE status = 'delivered')::int AS to_invoice,
              count(*) FILTER (WHERE status IN ('confirmed','delivered','done') AND order_date > current_date - 30)::int AS orders,
              count(*) FILTER (WHERE status IN ('confirmed','delivered','done') AND order_date <= current_date - 30 AND order_date > current_date - 60)::int AS orders_before,
              COALESCE(sum(total) FILTER (WHERE status IN ('confirmed','delivered','done') AND order_date > current_date - 30), 0)::numeric(20,2) AS revenue,
              COALESCE(sum(total) FILTER (WHERE status IN ('confirmed','delivered','done') AND order_date <= current_date - 30 AND order_date > current_date - 60), 0)::numeric(20,2) AS revenue_before
         FROM (SELECT * FROM sales_order WHERE ${scope.sql}) o`,
      scope.params,
    );
    const x = r.rows[0];
    const change = Number(x.revenue_before) > 0 ? (await tx.query("SELECT round(($1::numeric - $2::numeric) * 100 / $2::numeric, 1)::text AS c", [x.revenue, x.revenue_before])).rows[0].c : null;
    return { toConfirm: x.to_confirm, toDeliver: x.to_deliver, toInvoice: x.to_invoice, orders: x.orders, ordersBefore: x.orders_before, revenue: x.revenue, revenueBefore: x.revenue_before, revenueChange: change };
  });
}

export type SalesReportBy = "month" | "salesperson" | "product" | "customer";
export interface SalesReportRow { key: string; label: string; orders: number; qty: string | null; net: string }

/** Firm orders (confirmed, delivered, done) added up by one dimension, biggest first (by month: newest first). `days` limits to recent orders. */
export async function salesReport(ctx: Ctx, f: { by: SalesReportBy; days?: number }): Promise<SalesReportRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `AND o.order_date > current_date - $${params.push(f.days)}::int` : "";
    const base = `FROM (SELECT * FROM sales_order WHERE ${scope.sql}) o`;
    const where = `WHERE o.status IN ('confirmed','delivered','done') ${recent}`;
    let sql: string;
    if (f.by === "product") {
      sql = `SELECT p.id::text AS key, p.name AS label, count(DISTINCT o.id)::int AS orders, sum(sl.qty)::text AS qty, coalesce(sum(sl.line_subtotal), 0)::numeric(20,2)::text AS net
               ${base} JOIN sales_line sl ON sl.order_id = o.id JOIN product p ON p.id = sl.product_id ${where} GROUP BY p.id, p.name ORDER BY sum(sl.line_subtotal) DESC`;
    } else if (f.by === "customer") {
      sql = `SELECT c.id::text AS key, c.name AS label, count(*)::int AS orders, NULL::text AS qty, coalesce(sum(o.subtotal), 0)::numeric(20,2)::text AS net
               ${base} JOIN party c ON c.id = o.customer_id ${where} GROUP BY c.id, c.name ORDER BY sum(o.subtotal) DESC`;
    } else if (f.by === "salesperson") {
      sql = `SELECT u.id::text AS key, u.name AS label, count(*)::int AS orders, NULL::text AS qty, coalesce(sum(o.subtotal), 0)::numeric(20,2)::text AS net
               ${base} JOIN app_user u ON u.id = o.created_by ${where} GROUP BY u.id, u.name ORDER BY sum(o.subtotal) DESC`;
    } else {
      sql = `SELECT to_char(o.order_date, 'YYYY-MM') AS key, to_char(o.order_date, 'YYYY-MM') AS label, count(*)::int AS orders, NULL::text AS qty, coalesce(sum(o.subtotal), 0)::numeric(20,2)::text AS net
               ${base} ${where} GROUP BY 1 ORDER BY 1 DESC`;
    }
    const { rows } = await tx.query(sql, params);
    return rows as SalesReportRow[];
  });
}
