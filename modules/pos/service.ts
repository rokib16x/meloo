import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { getRow, insertRow, listRows } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, percent, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import type { Product } from "../catalog/service";

const REGISTER = "pos.register";
const SESSION = "pos.session";
const ORDER = "pos.order";

export type Method = "cash" | "card" | "mobile" | "other" | "gift_card" | "loyalty";
/** Tenders that are spent from a balance the shop keeps (a pack must handle them) and never give change. */
export const VOUCHER_METHODS: Method[] = ["gift_card", "loyalty"];

export interface Register {
  id: string;
  outlet_id: string;
  name: string;
  default_tax_rate: string;
  is_active: boolean;
}
export interface Session {
  id: string;
  register_id: string;
  outlet_id: string;
  number: string;
  status: "open" | "closed";
  opening_cash: string;
  opened_by: string;
  opened_at: string;
  expected_cash: string | null;
  counted_cash: string | null;
  closed_at: string | null;
  note: string | null;
}
export interface PosOrder {
  id: string;
  session_id: string;
  outlet_id: string;
  number: string;
  kind: "sale" | "refund";
  refund_of: string | null;
  customer_id: string | null;
  subtotal: string;
  tax_total: string;
  total: string;
  change_given: string;
  tip: string;
  note: string | null;
  created_by: string;
  created_at: string;
}
export interface PosLine {
  id: string;
  order_id: string;
  seq: number;
  product_id: string;
  sku?: string;
  product_name?: string;
  description: string | null;
  qty: string;
  unit_price: string;
  discount_pct: string;
  tax_rate: string;
  line_subtotal: string;
  tax_amount: string;
  refunded_qty: string;
  refund_of_line?: string | null;
  /** Pack data: { lotId?, rxLineId? }. */
  extra: Record<string, string>;
}
export interface PosPayment {
  id: string;
  method: Method;
  amount: string;
  reference: string | null;
}
export interface PosOrderView extends PosOrder {
  lines: PosLine[];
  payments: PosPayment[];
}

/** What other modules receive when a sale or refund is complete. */
/** Offered to packs when a sale carries a gift card or loyalty payment: each handler adds the methods it spent to `handled`, or throws. */
export interface TenderPayload { order: PosOrder; payments: PosPayment[]; handled: Set<string> }

export interface PaidPayload {
  order: PosOrder;
  lines: (PosLine & { kind: "goods" | "service"; restock: boolean })[];
  payments: PosPayment[];
}
export interface ClosedPayload {
  session: Session;
  expected: string;
  counted: string;
  difference: string;
}

const money = decimal({ int: 16, frac: 2, message: "Enter an amount (up to 2 decimals, not negative)." });

function friendly(err: unknown): never {
  if (uniqueViolation(err)?.includes("pos_session_one_open")) throw new UserError("That register already has an open shift. Close it first.");
  if (uniqueViolation(err)?.includes("outlet_id_name")) throw new UserError("A register with that name already exists in this outlet.");
  throw err;
}

const sql = async (tx: Tx, expr: string, params: unknown[]): Promise<string> => (await tx.query(`SELECT (${expr})::text AS v`, params)).rows[0].v as string;

/** Order totals, computed by the database with the same rounding as the generated line columns. */
async function totalsOf(tx: Tx, rows: { qty: string; price: string; disc: string; tax: string }[]): Promise<{ subtotal: string; tax: string; total: string }> {
  const r = await tx.query(
    `WITH l AS (SELECT round(q::numeric * p::numeric * (1 - d::numeric / 100), 2) AS sub, t::numeric AS rate
                  FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) AS x(q, p, d, t))
     SELECT COALESCE(sum(sub), 0)::numeric(20, 2)::text AS subtotal, COALESCE(sum(round(sub * rate / 100, 2)), 0)::numeric(20, 2)::text AS tax,
            (COALESCE(sum(sub), 0) + COALESCE(sum(round(sub * rate / 100, 2)), 0))::numeric(20, 2)::text AS total FROM l`,
    [rows.map((x) => x.qty), rows.map((x) => x.price), rows.map((x) => x.disc), rows.map((x) => x.tax)],
  );
  return r.rows[0];
}

export interface CheckPayload { outletId: string; customerId: string | null; coupons: string[]; lines: { productId: string; qty: string; extra: Record<string, string> }[] }
/** Mutable on purpose: handlers set `price` on the lines they know a better price for. */
export interface PricePayload { outletId: string; customerId: string | null; /** Coupon codes typed at the till. */ coupons: string[]; lines: { productId: string; qty: string; price: string; /** The product's own price, for handlers that only act when nobody else has priced the line. */ base: string; fixed: boolean }[] }
export interface BarcodePayload { code: string; hit: { productId: string; qty: string } | null }

/** What each line costs: the product's price, unless a pack (price lists) improves on it. A price typed by a manager is never touched. */
async function priceLines(tx: Tx, ctx: Ctx, outletId: string, customerId: string | undefined | null, lines: Omit<PricePayload["lines"][number], "base">[], coupons: string[] = []): Promise<string[]> {
  const payload: PricePayload = { outletId, customerId: customerId ?? null, coupons, lines: lines.map((l) => ({ ...l, base: l.price })) };
  await emit<PricePayload>(tx, ctx, "pos.price", payload);
  return payload.lines.map((l) => l.price);
}

/** Prices the till should show for what is in the basket (the same answer checkout will use). */
export async function quotePrices(ctx: Ctx, input: { outletId: string; customerId?: string; coupons?: string[]; lines: { productId: string; qty: string }[] }): Promise<string[]> {
  const d = check(z.object({ outletId: uuid(), customerId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)), lines: z.array(z.object({ productId: uuid(), qty: quantity })).max(200), coupons: z.array(couponCode).max(5).default([]) }), input, UserError);
  if (!d.lines.length) return [];
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "create");
    const base = await tx.query("SELECT id, sale_price::text AS price FROM product WHERE id = ANY($1::uuid[])", [d.lines.map((l) => l.productId)]);
    const price = new Map(base.rows.map((r) => [r.id as string, r.price as string]));
    return priceLines(tx, ctx, d.outletId, d.customerId, d.lines.map((l) => ({ productId: l.productId, qty: l.qty, price: price.get(l.productId) ?? "0", fixed: false })), d.coupons);
  });
}

/** Scan or type a code: a product's barcode or SKU, or an alias a pack knows (a six-pack barcode). */
export async function lookupCode(ctx: Ctx, code: string): Promise<{ productId: string; name: string; qty: string } | null> {
  const c = code.trim();
  if (!c) return null;
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "create");
    const own = await tx.query("SELECT id FROM product WHERE is_active AND (barcode = $1 OR lower(sku) = lower($1)) ORDER BY (barcode = $1) DESC LIMIT 1", [c]);
    const payload: BarcodePayload = { code: c, hit: own.rows[0] ? { productId: own.rows[0].id as string, qty: "1" } : null };
    await emit<BarcodePayload>(tx, ctx, "pos.barcode", payload);
    if (!payload.hit) return null;
    const p = await tx.query("SELECT name FROM product WHERE id = $1 AND is_active", [payload.hit.productId]);
    return p.rows[0] ? { productId: payload.hit.productId, name: p.rows[0].name as string, qty: payload.hit.qty } : null;
  });
}

// ---------------------------------------------------------------- registers

export async function createRegister(ctx: Ctx, input: { outletId: string; name: string; defaultTaxRate?: string }): Promise<Register> {
  const d = check(z.object({ outletId: uuid("Choose the outlet."), name: z.string().trim().min(1, "Enter a name.").max(80), defaultTaxRate: percent.default("0") }), input, UserError);
  return withTenant(ctx.tenantId, (tx) => insertRow<Register>(tx, ctx, catalogue, REGISTER, { outlet_id: d.outletId, name: d.name, default_tax_rate: d.defaultTaxRate })).catch(friendly);
}

export const listRegisters = (ctx: Ctx) =>
  withTenant(ctx.tenantId, (tx) => listRows<Register>(tx, ctx, catalogue, REGISTER, { orderBy: "name", limit: 200 })).then((r) => r.rows);

// ---------------------------------------------------------------- shifts

export async function openSession(ctx: Ctx, input: { registerId: string; openingCash?: string; note?: string }): Promise<Session> {
  const d = check(z.object({ registerId: uuid("Choose a register."), openingCash: money.default("0"), note: z.string().trim().max(500).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const reg = await getRow<Register>(tx, ctx, catalogue, REGISTER, d.registerId);
    if (!reg.is_active) throw new UserError("That register isn't in use.");
    const number = await nextNumber(tx, ctx.tenantId, "pos.session", "SH");
    return insertRow<Session>(tx, ctx, catalogue, SESSION, { register_id: reg.id, outlet_id: reg.outlet_id, number, opening_cash: d.openingCash, opened_by: ctx.userId, note: d.note || null });
  }).catch(friendly);
}

/** The shift you currently have open at a register, if any. */
export async function openSessionFor(ctx: Ctx, registerId: string): Promise<Session | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SESSION, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, SESSION, "read");
    const r = await tx.query(`SELECT * FROM (SELECT * FROM pos_session WHERE ${scope.sql}) s WHERE s.register_id = $${scope.params.length + 1} AND s.status = 'open'`, [...scope.params, registerId]);
    return (r.rows[0] as Session | undefined) ?? null;
  });
}

export async function listSessions(ctx: Ctx, f: { limit?: number } = {}): Promise<(Session & { register_name: string; sales_total: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SESSION, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, SESSION, "read");
    const r = await tx.query(
      `SELECT s.*, s.opening_cash::text AS opening_cash, s.expected_cash::text AS expected_cash, s.counted_cash::text AS counted_cash, s.opened_at::text AS opened_at, s.closed_at::text AS closed_at,
              reg.name AS register_name,
              COALESCE((SELECT sum(CASE WHEN o.kind = 'sale' THEN o.total ELSE -o.total END) FROM pos_order o WHERE o.session_id = s.id), 0)::numeric(20, 2)::text AS sales_total
         FROM (SELECT * FROM pos_session WHERE ${scope.sql}) s JOIN pos_register reg ON reg.id = s.register_id
        ORDER BY s.opened_at DESC LIMIT ${Math.min(f.limit ?? 50, 200)}`,
      scope.params,
    );
    return r.rows;
  });
}

async function ownSessionTx(tx: Tx, ctx: Ctx, sessionId: string, action?: "close_any"): Promise<Session> {
  const s = await getRow<Session>(tx, ctx, catalogue, SESSION, sessionId);
  if (s.status !== "open") throw new UserError("That shift is closed.");
  if (s.opened_by !== ctx.userId && !(action && (await canActAt(tx, ctx, catalogue, SESSION, action, s.outlet_id)))) {
    throw new UserError("That shift belongs to another cashier.");
  }
  return s;
}

// ---------------------------------------------------------------- selling

const saleLine = z.object({
  productId: uuid("Choose a product for every line."),
  extra: z.record(z.string(), z.string().max(80)).optional(),
  description: z.string().trim().max(300).optional(),
  qty: quantity,
  unitPrice: unitPrice.optional(),
  discountPct: percent.default("0"),
  taxRate: percent.optional(),
});
const payment = z.object({ method: z.enum(["cash", "card", "mobile", "other", "gift_card", "loyalty"]), amount: money, reference: z.string().trim().max(80).optional() });
const couponCode = z.string().trim().toUpperCase().max(30);
const checkoutInput = z.object({
  /** Coupon codes the customer handed over. */
  coupons: z.array(couponCode).max(5).default([]),
  /** Made by the till for this sale, so sending it twice rings it up once. */
  clientId: z.string().uuid().optional(),
  sessionId: uuid("Open a shift first."),
  customerId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  note: z.string().trim().max(500).optional(),
  /** A tip added to the bill; it is paid with it but is not sales or VAT. */
  tip: decimal({ int: 14, frac: 2, message: "Enter a tip like 20.00." }).default("0"),
  lines: z.array(saleLine).min(1, "Add at least one item.").max(200),
  payments: z.array(payment).min(1, "Take a payment.").max(8),
});
export type CheckoutInput = z.input<typeof checkoutInput>;

/** Ring up a sale and take payment in one go. Cash over the total comes back as change. Stock and the books follow through events. */
export async function checkout(ctx: Ctx, raw: CheckoutInput): Promise<PosOrderView> {
  return withTenant(ctx.tenantId, (tx) => checkoutTx(tx, ctx, raw)).catch(friendly);
}

/**
 * Same as checkout, inside a transaction the caller owns (a restaurant tab is paid and closed together).
 * trustedPrices: the caller (not the cashier) set the prices, so the discount permission isn't needed.
 */
export async function checkoutTx(tx: Tx, ctx: Ctx, raw: CheckoutInput, opts: { trustedPrices?: boolean } = {}): Promise<PosOrderView> {
  const d = check(checkoutInput, raw, UserError);
  {
    if (d.clientId) {
      // The same sale again: hand back the receipt that already exists. (Someone else's sale is never revealed.)
      await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`pos.client:${d.clientId}`]);
      const again = (await tx.query("SELECT id FROM pos_order WHERE client_id = $1 AND created_by = $2", [d.clientId, ctx.userId])).rows[0];
      if (again) return viewOfTx(tx, again.id as string);
      if ((await tx.query("SELECT 1 FROM pos_order WHERE client_id = $1", [d.clientId])).rowCount) throw new UserError("That sale was already recorded.");
    }
    const session = await ownSessionTx(tx, ctx, d.sessionId);
    const reg = await getRow<Register>(tx, ctx, catalogue, REGISTER, session.register_id);
    const products = await tx.query("SELECT id, name, sale_price::text AS sale_price, is_active, kind FROM product WHERE id = ANY($1::uuid[])", [d.lines.map((l) => l.productId)]);
    const byId = new Map(products.rows.map((p) => [p.id as string, p as Pick<Product, "id" | "name" | "sale_price" | "is_active" | "kind">]));
    for (const l of d.lines) {
      const p = byId.get(l.productId);
      if (!p) throw new UserError("One of the products doesn't exist.");
      if (!p.is_active) throw new UserError(`${p.name} is inactive.`);
    }
    // Changing a price or giving a discount is a manager's call.
    const custom = d.lines.some((l) => Number(l.discountPct) > 0 || (l.unitPrice !== undefined && l.unitPrice !== byId.get(l.productId)!.sale_price && Number(l.unitPrice) !== Number(byId.get(l.productId)!.sale_price)));
    if (custom && !opts.trustedPrices && !(await canActAt(tx, ctx, catalogue, ORDER, "discount", session.outlet_id))) {
      throw new UserError("You don't have permission to change prices or give discounts. Ask a manager.");
    }
    if (d.customerId) {
      const c = await tx.query("SELECT 1 FROM party WHERE id = $1 AND is_customer AND is_active", [d.customerId]);
      if (!c.rowCount) throw new UserError("That customer doesn't exist or isn't marked as a customer.");
    }

    // Packs may price lines (price lists, quantity breaks) and may refuse a sale (prescription rules) before anything is written.
    const priced = await priceLines(tx, ctx, session.outlet_id, d.customerId, d.lines.map((l) => ({ productId: l.productId, qty: l.qty, price: l.unitPrice ?? byId.get(l.productId)!.sale_price, fixed: l.unitPrice !== undefined })), d.coupons);
    await emit<CheckPayload>(tx, ctx, "pos.checkout.check", { outletId: session.outlet_id, customerId: d.customerId ?? null, coupons: d.coupons, lines: d.lines.map((l) => ({ productId: l.productId, qty: l.qty, extra: l.extra ?? {} })) });
    const resolved = d.lines.map((l, i) => ({ ...l, price: priced[i]!, tax: l.taxRate ?? reg.default_tax_rate }));
    const t = await totalsOf(tx, resolved.map((l) => ({ qty: l.qty, price: l.price, disc: l.discountPct, tax: l.tax })));
    const total = t.total;
    if (Number(total) <= 0) throw new UserError("The total is zero. Add priced items.");

    // Payments must cover the total; any excess is change and must come out of cash.
    const sum = (await tx.query("SELECT COALESCE(sum(a::numeric), 0)::text AS s, COALESCE(sum(a::numeric) FILTER (WHERE m = 'cash'), 0)::text AS c FROM unnest($1::text[], $2::text[]) AS p(m, a)", [d.payments.map((p) => p.method), d.payments.map((p) => p.amount)])).rows[0];
    // A gift card or points can't be "overpaid": the rest of the bill is paid another way, and there is no change from them.
    const voucherSum = (await tx.query("SELECT COALESCE(sum(a::numeric) FILTER (WHERE m = ANY($3::text[])), 0)::text AS s FROM unnest($1::text[], $2::text[]) AS p(m, a)", [d.payments.map((p) => p.method), d.payments.map((p) => p.amount), VOUCHER_METHODS])).rows[0].s as string;
    if (Number(await sql(tx, "$1::numeric - $2::numeric", [voucherSum, total])) > 0) throw new UserError("A gift card or points can't pay more than the bill. Lower the amount.");
    const billed = await sql(tx, "$1::numeric + $2::numeric", [total, d.tip]);
    const short = await sql(tx, "$1::numeric - $2::numeric", [billed, sum.s]);
    if (Number(short) > 0) throw new UserError(`The payments are short by ${short}.`);
    const change = await sql(tx, "$1::numeric - $2::numeric", [sum.s, billed]);
    if (Number(change) > Number(sum.c)) throw new UserError("Change can only be given back from cash. Reduce the card or mobile amount.");

    const number = await nextNumber(tx, ctx.tenantId, "pos.order", "R");
    const order = (
      await tx.query(
        `INSERT INTO pos_order (tenant_id, session_id, outlet_id, number, kind, customer_id, subtotal, tax_total, total, change_given, note, created_by, client_id, coupons, tip)
         VALUES ($1,$2,$3,$4,'sale',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [ctx.tenantId, session.id, session.outlet_id, number, d.customerId ?? null, t.subtotal, t.tax, total, change, d.note ?? null, ctx.userId, d.clientId ?? null, d.coupons, d.tip],
      )
    ).rows[0] as PosOrder;
    let seq = 1;
    for (const l of resolved) {
      await tx.query(`INSERT INTO pos_line (tenant_id, order_id, seq, product_id, description, qty, unit_price, discount_pct, tax_rate, extra, line_subtotal, tax_amount)
         SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10, x.sub, round(x.sub * $9::numeric / 100, 2) FROM (SELECT round($6::numeric * $7::numeric * (1 - $8::numeric / 100), 2) AS sub) x`, [ctx.tenantId, order.id, seq++, l.productId, l.description ?? null, l.qty, l.price, l.discountPct, l.tax, JSON.stringify(l.extra ?? {})]);
    }
    // The change comes out of cash, so the drawer records only what stayed in it.
    let remainingChange = change;
    for (const p of [...d.payments].sort((a, b) => (a.method === "cash" ? -1 : 0) - (b.method === "cash" ? -1 : 0))) {
      let amount = p.amount;
      if (p.method === "cash" && Number(remainingChange) > 0) {
        const take = Number(remainingChange) > Number(amount) ? amount : remainingChange;
        amount = await sql(tx, "$1::numeric - $2::numeric", [amount, take]);
        remainingChange = await sql(tx, "$1::numeric - $2::numeric", [remainingChange, take]);
      }
      if (Number(amount) > 0) await tx.query("INSERT INTO pos_payment (tenant_id, order_id, method, amount, reference) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, order.id, p.method, amount, p.reference ?? null]);
    }
    const stored = (await tx.query("SELECT id, method, amount::text AS amount, reference FROM pos_payment WHERE order_id = $1 ORDER BY method", [order.id])).rows as PosPayment[];
    const vouchers = stored.filter((p) => VOUCHER_METHODS.includes(p.method));
    if (vouchers.length) {
      const tender: TenderPayload = { order, payments: stored, handled: new Set() };
      await emit<TenderPayload>(tx, ctx, "pos.tender", tender);
      for (const v of vouchers) if (!tender.handled.has(v.method)) throw new UserError(v.method === "gift_card" ? "Gift cards aren't set up in this shop." : "Loyalty points aren't set up in this shop.");
    }
    return finish(tx, ctx, order, new Set());
  }
}

/** An order as the receipt shows it, with no events fired. */
async function viewOfTx(tx: Tx, orderId: string): Promise<PosOrderView> {
  const lines = (await tx.query("SELECT l.*, l.qty::text AS qty, l.unit_price::text AS unit_price, l.discount_pct::text AS discount_pct, l.tax_rate::text AS tax_rate, l.line_subtotal::text AS line_subtotal, l.tax_amount::text AS tax_amount, l.refunded_qty::text AS refunded_qty, p.sku, p.name AS product_name, p.kind FROM pos_line l JOIN product p ON p.id = l.product_id WHERE l.order_id = $1 ORDER BY l.seq", [orderId])).rows;
  const payments = (await tx.query("SELECT id, method, amount::text AS amount, reference FROM pos_payment WHERE order_id = $1 ORDER BY method", [orderId])).rows as PosPayment[];
  const full = (await tx.query("SELECT *, subtotal::text AS subtotal, tax_total::text AS tax_total, total::text AS total, change_given::text AS change_given, tip::text AS tip, created_at::text AS created_at FROM pos_order WHERE id = $1", [orderId])).rows[0] as PosOrder;
  return { ...full, lines, payments };
}

async function finish(tx: Tx, ctx: Ctx, order: PosOrder, restock: Set<string>): Promise<PosOrderView> {
  const lines = (await tx.query("SELECT l.*, l.qty::text AS qty, l.unit_price::text AS unit_price, l.discount_pct::text AS discount_pct, l.tax_rate::text AS tax_rate, l.line_subtotal::text AS line_subtotal, l.tax_amount::text AS tax_amount, l.refunded_qty::text AS refunded_qty, p.sku, p.name AS product_name, p.kind FROM pos_line l JOIN product p ON p.id = l.product_id WHERE l.order_id = $1 ORDER BY l.seq", [order.id])).rows;
  const payments = (await tx.query("SELECT id, method, amount::text AS amount, reference FROM pos_payment WHERE order_id = $1 ORDER BY method", [order.id])).rows as PosPayment[];
  const full = (await tx.query("SELECT *, subtotal::text AS subtotal, tax_total::text AS tax_total, total::text AS total, change_given::text AS change_given, tip::text AS tip, created_at::text AS created_at FROM pos_order WHERE id = $1", [order.id])).rows[0] as PosOrder;
  await emit<PaidPayload>(tx, ctx, "pos.order.paid", { order: full, lines: lines.map((l) => ({ ...l, restock: restock.has(l.id as string) })) as PaidPayload["lines"], payments });
  return { ...full, lines, payments };
}

// ---------------------------------------------------------------- refunds

const refundInput = z.object({
  orderId: uuid("Choose the sale to refund."),
  sessionId: uuid("Open a shift first."),
  method: z.enum(["cash", "card", "mobile", "other"]).default("cash"),
  lines: z.array(z.object({ lineId: uuid(), qty: quantity, restock: z.boolean().default(false) })).min(1, "Choose what to refund.").max(200),
});

/** Give money back for some or all of a past sale. Refunds can't exceed what was sold, and each is its own receipt. */
export async function refundOrder(ctx: Ctx, raw: z.input<typeof refundInput>): Promise<PosOrderView> {
  const d = check(refundInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const session = await ownSessionTx(tx, ctx, d.sessionId);
    const orig = await getRow<PosOrder>(tx, ctx, catalogue, ORDER, d.orderId);
    await assertCanActAt(tx, ctx, catalogue, ORDER, "refund", orig.outlet_id);
    if (orig.kind !== "sale") throw new UserError("A refund can't be refunded again.");
    if (orig.outlet_id !== session.outlet_id) throw new UserError("Refund at the outlet where the sale was made.");
    const picked: { src: Record<string, any>; qty: string; restock: boolean; sub?: string; tax?: string }[] = [];
    for (const l of d.lines) {
      const src = (await tx.query("SELECT id, product_id, description, qty::text AS qty, unit_price::text AS unit_price, discount_pct::text AS discount_pct, tax_rate::text AS tax_rate, refunded_qty::text AS refunded_qty, line_subtotal::text AS line_subtotal, tax_amount::text AS tax_amount, extra FROM pos_line WHERE id = $1 AND order_id = $2", [l.lineId, orig.id])).rows[0];
      if (!src) throw new UserError("One of the items isn't on that sale.");
      const left = await sql(tx, "$1::numeric - $2::numeric", [src.qty, src.refunded_qty]);
      if (Number(await sql(tx, "$1::numeric - $2::numeric", [left, l.qty])) < 0) throw new UserError(`Only ${left.replace(/\.?0+$/, "")} left to refund for one of the items.`);
      picked.push({ src, qty: l.qty, restock: l.restock });
    }
    // Each piece refunded is a pro-rata share of what the line was charged: the share up to now less the share already given back,
    // so refunding a line in any number of pieces adds up to exactly what was taken.
    const share = async (amount: string, qtyAfter: string, qtyBefore: string, qtyAll: string) =>
      sql(tx, "round($1::numeric * $2::numeric / $4::numeric, 2) - round($1::numeric * $3::numeric / $4::numeric, 2)", [amount, qtyAfter, qtyBefore, qtyAll]);
    for (const p of picked) {
      const after = await sql(tx, "$1::numeric + $2::numeric", [p.src.refunded_qty, p.qty]);
      p.sub = await share(p.src.line_subtotal, after, p.src.refunded_qty, p.src.qty);
      p.tax = await share(p.src.tax_amount, after, p.src.refunded_qty, p.src.qty);
    }
    const t = { subtotal: "0", tax: "0", total: "0" };
    t.subtotal = (await tx.query("SELECT COALESCE(sum(v::numeric), 0)::numeric(20, 2)::text AS s FROM unnest($1::text[]) v", [picked.map((p) => p.sub)])).rows[0].s;
    t.tax = (await tx.query("SELECT COALESCE(sum(v::numeric), 0)::numeric(20, 2)::text AS s FROM unnest($1::text[]) v", [picked.map((p) => p.tax)])).rows[0].s;
    t.total = await sql(tx, "$1::numeric + $2::numeric", [t.subtotal, t.tax]);
    if (Number(t.total) <= 0) throw new UserError("The refund total is zero.");
    const number = await nextNumber(tx, ctx.tenantId, "pos.order", "R");
    const order = (
      await tx.query(
        `INSERT INTO pos_order (tenant_id, session_id, outlet_id, number, kind, refund_of, customer_id, subtotal, tax_total, total, created_by)
         VALUES ($1,$2,$3,$4,'refund',$5,$6,$7,$8,$9,$10) RETURNING *`,
        [ctx.tenantId, session.id, session.outlet_id, number, orig.id, orig.customer_id, t.subtotal, t.tax, t.total, ctx.userId],
      )
    ).rows[0] as PosOrder;
    const restock = new Set<string>();
    let seq = 1;
    for (const p of picked) {
      const ins = await tx.query(
        `INSERT INTO pos_line (tenant_id, order_id, seq, product_id, description, qty, unit_price, discount_pct, tax_rate, refund_of_line, extra, line_subtotal, tax_amount) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [ctx.tenantId, order.id, seq++, p.src.product_id, p.src.description, p.qty, p.src.unit_price, p.src.discount_pct, p.src.tax_rate, p.src.id, JSON.stringify(p.src.extra ?? {}), p.sub, p.tax],
      );
      await tx.query("UPDATE pos_line SET refunded_qty = refunded_qty + $2 WHERE id = $1", [p.src.id, p.qty]);
      if (p.restock) restock.add(ins.rows[0].id as string);
    }
    await tx.query("INSERT INTO pos_payment (tenant_id, order_id, method, amount) VALUES ($1,$2,$3,$4)", [ctx.tenantId, order.id, d.method, t.total]);
    return finish(tx, ctx, order, restock);
  }).catch(friendly);
}

// ---------------------------------------------------------------- closing and reports

export interface ShiftSummary {
  session: Session;
  sales: string;
  refunds: string;
  tax: string;
  by_method: { method: Method; net: string }[];
  expected_cash: string;
}

export async function shiftSummary(ctx: Ctx, sessionId: string): Promise<ShiftSummary> {
  return withTenant(ctx.tenantId, (tx) => summaryTx(tx, ctx, sessionId));
}

async function summaryTx(tx: Tx, ctx: Ctx, sessionId: string): Promise<ShiftSummary> {
  const session = await getRow<Session>(tx, ctx, catalogue, SESSION, sessionId);
  const t = (
    await tx.query(
      `SELECT COALESCE(sum(total) FILTER (WHERE kind = 'sale'), 0)::numeric(20, 2)::text AS sales, COALESCE(sum(total) FILTER (WHERE kind = 'refund'), 0)::numeric(20, 2)::text AS refunds,
              COALESCE(sum(CASE WHEN kind = 'sale' THEN tax_total ELSE -tax_total END), 0)::numeric(20, 2)::text AS tax
         FROM pos_order WHERE session_id = $1`,
      [sessionId],
    )
  ).rows[0];
  const m = await tx.query(
    `SELECT p.method, sum(CASE WHEN o.kind = 'sale' THEN p.amount ELSE -p.amount END)::numeric(20, 2)::text AS net
       FROM pos_payment p JOIN pos_order o ON o.id = p.order_id WHERE o.session_id = $1 GROUP BY p.method ORDER BY p.method`,
    [sessionId],
  );
  const cashNet = (m.rows.find((r) => r.method === "cash")?.net as string | undefined) ?? "0";
  const moved = (await tx.query("SELECT COALESCE(sum(CASE kind WHEN 'in' THEN amount ELSE -amount END), 0)::numeric(20, 2)::text AS net FROM pos_cash_move WHERE session_id = $1", [sessionId])).rows[0].net as string;
  const expected = await sql(tx, "$1::numeric + $2::numeric + $3::numeric", [session.opening_cash, cashNet, moved]);
  return { session, sales: t.sales, refunds: t.refunds, tax: t.tax, by_method: m.rows as ShiftSummary["by_method"], expected_cash: expected };
}

/** End the shift: count the drawer, record the difference, and let the books take up any over or short. */
export async function closeSession(ctx: Ctx, input: { sessionId: string; countedCash: string; note?: string }): Promise<ShiftSummary & { difference: string }> {
  const d = check(z.object({ sessionId: uuid(), countedCash: money, note: z.string().trim().max(500).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await ownSessionTx(tx, ctx, d.sessionId, "close_any");
    const sum = await summaryTx(tx, ctx, d.sessionId);
    await tx.query("UPDATE pos_session SET status = 'closed', expected_cash = $2, counted_cash = $3, closed_by = $4, closed_at = now(), note = $5 WHERE id = $1", [d.sessionId, sum.expected_cash, d.countedCash, ctx.userId, d.note ?? null]);
    const session = (await tx.query("SELECT *, opening_cash::text AS opening_cash, expected_cash::text AS expected_cash, counted_cash::text AS counted_cash FROM pos_session WHERE id = $1", [d.sessionId])).rows[0] as Session;
    const difference = await sql(tx, "$1::numeric - $2::numeric", [d.countedCash, sum.expected_cash]);
    await emit<ClosedPayload>(tx, ctx, "pos.session.closed", { session, expected: sum.expected_cash, counted: d.countedCash, difference });
    return { ...sum, session, difference };
  }).catch(friendly);
}

export async function getOrder(ctx: Ctx, id: string): Promise<PosOrderView> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<PosOrder>(tx, ctx, catalogue, ORDER, id);
    const lines = (await tx.query("SELECT l.*, l.qty::text AS qty, l.unit_price::text AS unit_price, l.discount_pct::text AS discount_pct, l.tax_rate::text AS tax_rate, l.line_subtotal::text AS line_subtotal, l.tax_amount::text AS tax_amount, l.refunded_qty::text AS refunded_qty, p.sku, p.name AS product_name FROM pos_line l JOIN product p ON p.id = l.product_id WHERE l.order_id = $1 ORDER BY l.seq", [id])).rows as PosLine[];
    const payments = (await tx.query("SELECT id, method, amount::text AS amount, reference FROM pos_payment WHERE order_id = $1 ORDER BY method", [id])).rows as PosPayment[];
    return { ...o, lines, payments };
  });
}

export async function listOrders(ctx: Ctx, f: { sessionId?: string; limit?: number } = {}): Promise<(PosOrder & { register_name: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const params = [...scope.params];
    const extra = f.sessionId ? ` AND o.session_id = $${params.push(f.sessionId)}` : "";
    const r = await tx.query(
      `SELECT o.*, o.subtotal::text AS subtotal, o.tax_total::text AS tax_total, o.total::text AS total, o.change_given::text AS change_given, tip::text AS tip, o.created_at::text AS created_at, reg.name AS register_name
         FROM (SELECT * FROM pos_order WHERE ${scope.sql}) o JOIN pos_session s ON s.id = o.session_id JOIN pos_register reg ON reg.id = s.register_id
        WHERE true${extra} ORDER BY o.created_at DESC LIMIT ${Math.min(f.limit ?? 100, 500)}`,
      params,
    );
    return r.rows;
  });
}

/** Sales per day and outlet (refunds taken off), for the manager's overview. */
export async function dailySales(ctx: Ctx, f: { from: string; to: string }): Promise<{ day: string; outlet_id: string; outlet_name: string; orders: number; net: string; tax: string }[]> {
  check(z.object({ from: z.string(), to: z.string() }), f, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const n = scope.params.length;
    const r = await tx.query(
      `SELECT o.created_at::date::text AS day, o.outlet_id, ou.name AS outlet_name, count(*) FILTER (WHERE o.kind = 'sale')::int AS orders,
              sum(CASE WHEN o.kind = 'sale' THEN o.total ELSE -o.total END)::numeric(20, 2)::text AS net,
              sum(CASE WHEN o.kind = 'sale' THEN o.tax_total ELSE -o.tax_total END)::numeric(20, 2)::text AS tax
         FROM (SELECT * FROM pos_order WHERE ${scope.sql}) o JOIN outlet ou ON ou.id = o.outlet_id
        WHERE o.created_at::date BETWEEN $${n + 1} AND $${n + 2} GROUP BY 1, 2, 3 ORDER BY 1 DESC, 3`,
      [...scope.params, f.from, f.to],
    );
    return r.rows;
  });
}


/** Net sales per register for each of the last 7 days (today last), for the little chart on each register's card. */
export async function registerWeek(ctx: Ctx): Promise<Map<string, number[]>> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const r = await tx.query(
      `SELECT s.register_id, (current_date - o.created_at::date)::int AS ago,
              sum(CASE WHEN o.kind = 'sale' THEN o.total ELSE -o.total END)::numeric(20, 2)::text AS net
         FROM (SELECT * FROM pos_order WHERE ${scope.sql}) o JOIN pos_session s ON s.id = o.session_id
        WHERE o.created_at::date >= current_date - 6 GROUP BY 1, 2`,
      scope.params,
    );
    const out = new Map<string, number[]>();
    for (const x of r.rows as { register_id: string; ago: number; net: string }[]) {
      const days = out.get(x.register_id) ?? Array(7).fill(0);
      if (x.ago >= 0 && x.ago <= 6) days[6 - x.ago] = Number(x.net);
      out.set(x.register_id, days);
    }
    return out;
  });
}

const cashMove = z.object({ sessionId: uuid(), kind: z.enum(["in", "out"]), amount: decimal({ int: 14, frac: 2, min: "positive", message: "Enter an amount like 50.00." }), reason: z.string().trim().max(200).default("") });

/** Put cash into the drawer or take it out while the shift is open. Taking out more than the drawer should hold is refused. */
export async function recordCashMove(ctx: Ctx, raw: { sessionId: string; kind: "in" | "out"; amount: string; reason?: string }): Promise<void> {
  const d = check(cashMove, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    const session = await getRow<Session>(tx, ctx, catalogue, SESSION, d.sessionId);
    if (session.status !== "open") throw new UserError("This shift is closed.");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["pos-cash:" + d.sessionId]);
    if (d.kind === "out") {
      const sum = await summaryTx(tx, ctx, d.sessionId);
      if ((await sql(tx, "$1::numeric - $2::numeric < 0", [sum.expected_cash, d.amount])) === "true") throw new UserError("There isn't that much cash in the drawer.");
    }
    await tx.query("INSERT INTO pos_cash_move (tenant_id, session_id, kind, amount, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, d.sessionId, d.kind, d.amount, d.reason, ctx.userId]);
  });
}

export interface CashMove { id: string; kind: "in" | "out"; amount: string; reason: string; created_at: string; by: string }

/** Cash put in or taken out during a shift, newest first. */
export async function listCashMoves(ctx: Ctx, sessionId: string): Promise<CashMove[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow<Session>(tx, ctx, catalogue, SESSION, sessionId);
    return (await tx.query("SELECT m.id, m.kind, m.amount::text AS amount, m.reason, m.created_at::text AS created_at, COALESCE(u.name, '') AS by FROM pos_cash_move m LEFT JOIN app_user u ON u.id = m.created_by WHERE m.session_id = $1 ORDER BY m.created_at DESC", [sessionId])).rows as CashMove[];
  });
}

/** A paid order for a receipt page opened with a signed link, with the shop's name. No sign-in: the caller has checked the link. */
export async function publicReceipt(tenantId: string, orderId: string): Promise<(PosOrderView & { company: string }) | null> {
  return withTenant(tenantId, async (tx) => {
    if (!(await tx.query("SELECT 1 FROM pos_order WHERE id = $1", [orderId])).rowCount) return null;
    return { ...(await viewOfTx(tx, orderId)), company: (await tx.query("SELECT name FROM tenant")).rows[0].name as string };
  });
}
