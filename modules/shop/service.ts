import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, can, canActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { createParty } from "../contacts/service";
import { confirmSalesOrder, saveSalesOrder } from "../sales/service";

const SETTING = "shop.setting";
const PRODUCT = "shop.product";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ShopSettings {
  is_open: boolean; seller_id: string | null; seller_name: string | null; outlet_id: string | null; tax_rate: string; delivery_fee: string; delivery_product_id: string | null;
  min_order: string; pay_on_delivery: boolean; intro: string | null; block_out_of_stock: boolean;
}

// ---------------------------------------------------------------- the shop's rules (staff)

export async function getSettings(ctx: Ctx): Promise<ShopSettings> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETTING, "read");
    return settingsTx(tx);
  });
}

async function settingsTx(tx: Tx): Promise<ShopSettings> {
  const r = (await tx.query(
    `SELECT COALESCE(s.is_open, false) AS is_open, s.seller_id, u.name AS seller_name, s.outlet_id, COALESCE(s.tax_rate, 0)::text AS tax_rate, COALESCE(s.delivery_fee, 0)::text AS delivery_fee, s.delivery_product_id,
            COALESCE(s.min_order, 0)::text AS min_order, COALESCE(s.pay_on_delivery, true) AS pay_on_delivery, s.intro, COALESCE(s.block_out_of_stock, false) AS block_out_of_stock
       FROM (SELECT 1) x LEFT JOIN shop_setting s ON TRUE LEFT JOIN app_user u ON u.id = s.seller_id`,
  )).rows[0];
  return r as ShopSettings;
}

const settingsInput = z.object({
  isOpen: z.boolean(),
  sellerId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  outletId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  taxRate: z.string().trim().regex(/^\d{1,3}(\.\d{1,4})?$/, "Enter the VAT rate like 15.").refine((v) => Number(v) <= 100, "A rate can't be more than 100%.").default("0"),
  deliveryFee: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter the delivery fee like 80.").default("0"),
  deliveryProductId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  minOrder: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter the smallest order like 500.").default("0"),
  payOnDelivery: z.boolean().default(true),
  blockOutOfStock: z.boolean().default(false),
  intro: z.string().trim().max(1000).optional().transform((v) => v || null),
});

/** Open or close the shop and set its rules. The seller must hold the shop manager role; opening needs a seller and an outlet. */
export async function saveSettings(ctx: Ctx, raw: z.input<typeof settingsInput>): Promise<void> {
  const d = check(settingsInput, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, SETTING, "write");
    if (d.isOpen && (!d.sellerId || !d.outletId)) throw new UserError("Choose who web orders are made as, and the outlet, before opening the shop.");
    if (d.sellerId) {
      // The seller must really be able to do what a web order needs: add a customer and confirm a sales order at the outlet.
      if (!d.outletId) throw new UserError("Choose the outlet web orders belong to.");
      const seller: Ctx = { tenantId: ctx.tenantId, userId: d.sellerId };
      const ok = (await tx.query("SELECT 1 FROM app_user WHERE id = $1 AND is_active", [d.sellerId])).rowCount;
      if (!ok || !(await can(tx, seller, catalogue, "contacts.party", "create")) || !(await canActAt(tx, seller, catalogue, "sales.order", "confirm", d.outletId))) {
        throw new UserError("That person can't add customers and confirm sales orders. Give them the Shop Manager role first.");
      }
    }
    if (d.deliveryProductId) {
      const p = (await tx.query("SELECT kind, is_active FROM product WHERE id = $1", [d.deliveryProductId])).rows[0];
      if (!p?.is_active || p.kind !== "service") throw new UserError("The delivery fee is booked to a Service product.");
    }
    if (Number(d.deliveryFee) > 0 && !d.deliveryProductId) throw new UserError("Choose the service product the delivery fee is booked to.");
    await tx.query(
      `INSERT INTO shop_setting (tenant_id, is_open, seller_id, outlet_id, tax_rate, delivery_fee, delivery_product_id, min_order, pay_on_delivery, intro, block_out_of_stock) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (tenant_id) DO UPDATE SET is_open = $2, seller_id = $3, outlet_id = $4, tax_rate = $5, delivery_fee = $6, delivery_product_id = $7, min_order = $8, pay_on_delivery = $9, intro = $10, block_out_of_stock = $11`,
      [ctx.tenantId, d.isOpen, d.sellerId ?? null, d.outletId ?? null, d.taxRate, d.deliveryFee, d.deliveryProductId ?? null, d.minOrder, d.payOnDelivery, d.intro, d.blockOutOfStock],
    );
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, detail) VALUES ($1,$2,'shop.settings',$3,$4)", [ctx.tenantId, ctx.userId, SETTING, JSON.stringify({ open: d.isOpen })]);
  });
}

// ---------------------------------------------------------------- what is for sale (staff)

export interface ShopProductRow { product_id: string; sku: string; name: string; sale_price: string; kind: "goods" | "service"; published: boolean; headline: string | null; description: string | null }

/** Every active product with whether it is on the shop. */
export async function listShopProducts(ctx: Ctx, f: { q?: string; publishedOnly?: boolean } = {}): Promise<ShopProductRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PRODUCT, "read");
    const params: unknown[] = [];
    const w = ["p.is_active"];
    if (f.q?.trim()) w.push(`(p.name ILIKE $${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)} OR p.sku ILIKE $${params.length})`);
    if (f.publishedOnly) w.push("sp.product_id IS NOT NULL");
    return (await tx.query(
      `SELECT p.id AS product_id, p.sku, p.name, p.sale_price::text, p.kind, (sp.product_id IS NOT NULL) AS published, sp.headline, sp.description
         FROM product p LEFT JOIN shop_product sp ON sp.product_id = p.id WHERE ${w.join(" AND ")} ORDER BY (sp.product_id IS NULL), sp.position, p.name LIMIT 500`, params,
    )).rows as ShopProductRow[];
  });
}

export async function setPublished(ctx: Ctx, productId: string, on: boolean, text: { headline?: string; description?: string } = {}): Promise<void> {
  const d = check(z.object({ productId: uuid("Choose a product."), headline: z.string().trim().max(200).optional().transform((v) => v || null), description: z.string().trim().max(4000).optional().transform((v) => v || null) }), { productId, ...text }, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PRODUCT, on ? "create" : "delete");
    if (!on) {
      await tx.query("DELETE FROM shop_product WHERE product_id = $1", [d.productId]);
      return;
    }
    const p = (await tx.query("SELECT is_active FROM product WHERE id = $1", [d.productId])).rows[0];
    if (!p?.is_active) throw new UserError("That product isn't available.");
    await tx.query(
      "INSERT INTO shop_product (tenant_id, product_id, headline, description) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id, product_id) DO UPDATE SET headline = COALESCE($3, shop_product.headline), description = COALESCE($4, shop_product.description)",
      [ctx.tenantId, d.productId, d.headline, d.description],
    );
  });
}

// ---------------------------------------------------------------- the public shop (no sign-in)

export interface PublicShop { tenantId: string; company: string; intro: string | null; tax_rate: string; delivery_fee: string; min_order: string; pay_on_delivery: boolean; online_payment: boolean; block_out_of_stock: boolean }
export interface CatalogueItem { id: string; sku: string; name: string; headline: string | null; description: string | null; price: string; kind: "goods" | "service"; in_stock: boolean | null }

async function installedTx(tx: Tx): Promise<Set<string>> {
  return new Set((await tx.query("SELECT module FROM module_state WHERE state = 'installed'")).rows.map((r) => r.module as string));
}

/** The shop for a company, or nothing when it is closed (or not set up). */
export async function publicShop(tenantId: string | null): Promise<PublicShop | null> {
  if (!tenantId) return null;
  return withTenant(tenantId, async (tx) => {
    const s = await settingsTx(tx);
    if (!s.is_open || !s.seller_id || !s.outlet_id) return null;
    const have = await installedTx(tx);
    const online = have.has("payments_online") && have.has("billing") && !!(await tx.query("SELECT 1 FROM pay_provider WHERE enabled LIMIT 1")).rowCount;
    const company = (await tx.query("SELECT name FROM tenant")).rows[0].name as string;
    return { tenantId, company, intro: s.intro, tax_rate: s.tax_rate, delivery_fee: s.delivery_fee, min_order: s.min_order, pay_on_delivery: s.pay_on_delivery, online_payment: online, block_out_of_stock: s.block_out_of_stock };
  });
}

/** What visitors can buy. Stock is shown as in or out for goods (on hand anywhere, when Inventory is on), never as a number. */
export async function publicCatalogue(tenantId: string, f: { q?: string; ids?: string[] } = {}): Promise<CatalogueItem[]> {
  return withTenant(tenantId, async (tx) => {
    const have = await installedTx(tx);
    const params: unknown[] = [];
    const w = ["p.is_active"];
    if (f.q?.trim()) w.push(`(p.name ILIKE $${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)} OR sp.headline ILIKE $${params.length})`);
    if (f.ids) w.push(`p.id = ANY($${params.push(f.ids)}::uuid[])`);
    const stock = have.has("inventory") ? "(SELECT COALESCE(sum(b.qty), 0) > 0 FROM stock_balance b JOIN location x ON x.id = b.location_id WHERE b.product_id = p.id AND x.kind = 'internal' AND x.owner_party_id IS NULL)" : "NULL::boolean";
    return (await tx.query(
      `SELECT p.id, p.sku, p.name, sp.headline, sp.description, p.sale_price::text AS price, p.kind, CASE WHEN p.kind = 'goods' THEN ${stock} ELSE NULL END AS in_stock
         FROM shop_product sp JOIN product p ON p.id = sp.product_id WHERE ${w.join(" AND ")} ORDER BY sp.position, p.name LIMIT 200`, params,
    )).rows as CatalogueItem[];
  });
}

export interface CartLine { productId: string; qty: number }
export interface PricedCart { lines: { productId: string; name: string; qty: number; unit: string; total: string }[]; subtotal: string; delivery: string; tax: string; total: string; problems: string[] }

/** The cart priced from the database (never from what the browser says): unavailable products are dropped with a note, totals are summed in SQL. */
export async function priceCart(tenantId: string, cart: CartLine[]): Promise<PricedCart> {
  return withTenant(tenantId, async (tx) => {
    const s = await settingsTx(tx);
    const ids = [...new Set(cart.map((c) => c.productId))];
    const rows = ids.length
      ? (await tx.query("SELECT p.id, p.name, p.sale_price::text AS price FROM shop_product sp JOIN product p ON p.id = sp.product_id WHERE p.is_active AND p.id = ANY($1::uuid[])", [ids])).rows as { id: string; name: string; price: string }[]
      : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const problems: string[] = [];
    const lines: PricedCart["lines"] = [];
    for (const c of cart) {
      const p = byId.get(c.productId);
      if (!p) { problems.push("An item in your cart is no longer for sale and was removed."); continue; }
      const qty = Math.min(Math.max(Math.trunc(c.qty), 1), 1000);
      lines.push({ productId: p.id, name: p.name, qty, unit: p.price, total: "0" });
    }
    if (lines.length) {
      const t = (await tx.query("SELECT round(q::numeric * u::numeric, 2)::text AS t FROM unnest($1::int[], $2::text[]) AS x(q, u)", [lines.map((l) => l.qty), lines.map((l) => l.unit)])).rows;
      lines.forEach((l, i) => { l.total = t[i]!.t as string; });
    }
    const fee = lines.length && Number(s.delivery_fee) > 0 && s.delivery_product_id ? s.delivery_fee : "0";
    const sums = (await tx.query(
      `SELECT COALESCE(sum(t::numeric), 0)::numeric(20,2)::text AS sub, ($2::numeric)::numeric(20,2)::text AS fee,
              (COALESCE(sum(round(t::numeric * $1::numeric / 100, 2)), 0) + round($2::numeric * $1::numeric / 100, 2))::numeric(20,2)::text AS tax
         FROM unnest($3::text[]) AS x(t)`,
      [s.tax_rate, fee, lines.map((l) => l.total)],
    )).rows[0];
    const total = (await tx.query("SELECT ($1::numeric + $2::numeric + $3::numeric)::numeric(20,2)::text AS t", [sums.sub, sums.fee, sums.tax])).rows[0].t as string;
    return { lines, subtotal: sums.sub, delivery: sums.fee, tax: sums.tax, total, problems };
  });
}

const checkoutInput = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email: z.string().trim().max(200).refine((v) => EMAIL.test(v), "Enter a valid email address."),
  phone: z.string().trim().min(5, "Enter a phone number so we can reach you.").max(40),
  address: z.string().trim().min(5, "Enter the address to deliver to.").max(300),
  note: z.string().trim().max(500).optional().transform((v) => v || null),
  pay: z.enum(["online", "cash_on_delivery"], { message: "Choose how you will pay." }),
});

export interface Placed { orderNumber: string; payToken: string | null; message: string | null }

/**
 * Turn a cart into an order: the customer is found by email (or made), a sales order is made and confirmed as the shop's seller, and, for online payment,
 * an invoice is posted and a payment link is returned. If any step after the order fails the order still stands and the message says what happens next.
 */
export async function placeOrder(tenantId: string, cart: CartLine[], raw: z.input<typeof checkoutInput>): Promise<Placed> {
  const d = check(checkoutInput, raw, UserError);
  const shop = await publicShop(tenantId);
  if (!shop) throw new UserError("This shop is closed.");
  if (d.pay === "online" && !shop.online_payment) throw new UserError("Paying online isn't available. Choose cash on delivery.");
  if (d.pay === "cash_on_delivery" && !shop.pay_on_delivery) throw new UserError("Cash on delivery isn't offered. Pay online instead.");
  const priced = await priceCart(tenantId, cart);
  if (priced.problems.length) throw new UserError(priced.problems[0]!);
  if (!priced.lines.length) throw new UserError("Your cart is empty.");
  if (shop.block_out_of_stock) {
    const gone = (await publicCatalogue(tenantId, { ids: priced.lines.map((l) => l.productId) })).filter((p) => p.in_stock === false);
    if (gone.length) throw new UserError(`${gone[0]!.name} is out of stock. Remove it from your cart to continue.`);
  }
  if (Number(priced.subtotal) < Number(shop.min_order)) throw new UserError(`The smallest order is ${shop.min_order}. Add a little more.`);
  const s = await withTenant(tenantId, (tx) => settingsTx(tx));
  const seller: Ctx = { tenantId, userId: s.seller_id! };

  const customerId = await withTenant(tenantId, async (tx) => (await tx.query("SELECT id FROM party WHERE lower(email) = lower($1) AND is_customer AND is_active ORDER BY created_at LIMIT 1", [d.email])).rows[0]?.id as string | undefined)
    ?? (await createParty(seller, { name: d.name, kind: "person", email: d.email, phone: d.phone, addressLine: d.address, isCustomer: true, notes: "Added by an online order." })).id;
  const lines = priced.lines.map((l) => ({ productId: l.productId, qty: String(l.qty), unitPrice: l.unit, taxRate: shop.tax_rate }));
  if (Number(priced.delivery) > 0) lines.push({ productId: s.delivery_product_id!, qty: "1", unitPrice: priced.delivery, taxRate: shop.tax_rate });
  const order = await saveSalesOrder(seller, { outletId: s.outlet_id!, customerId, note: [`Web order. Deliver to: ${d.address}. Phone: ${d.phone}.`, d.note].filter(Boolean).join(" "), lines });
  const confirmed = await confirmSalesOrder(seller, order.id);
  await withTenant(tenantId, (tx) => tx.query("INSERT INTO shop_order (tenant_id, order_id, pay_method, contact_phone, delivery_address, note) VALUES ($1,$2,$3,$4,$5,$6)", [tenantId, confirmed.id, d.pay, d.phone, d.address, d.note]));
  if (d.pay === "cash_on_delivery") return { orderNumber: confirmed.number, payToken: null, message: null };

  // Online payment: invoice the whole order now (payment comes first, delivery after), then a link to pay it.
  try {
    const { invoiceUpfront } = await import("./upfront");
    const token = await invoiceUpfront(seller, confirmed.id);
    return { orderNumber: confirmed.number, payToken: token, message: null };
  } catch (e) {
    console.error("shop: could not prepare online payment for", confirmed.number, e instanceof Error ? e.message : e);
    return { orderNumber: confirmed.number, payToken: null, message: "We could not open the payment page just now. Your order is saved and we will send you a payment link." };
  }
}

/** Web orders for staff: the sales order with how it is paid and where it goes. */
export async function listWebOrders(ctx: Ctx, limit = 100): Promise<{ order_id: string; number: string; customer: string; total: string; status: string; pay_method: string; phone: string | null; address: string | null; created_at: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "shop.order", "read");
    return (await tx.query(
      `SELECT o.id AS order_id, o.number, c.name AS customer, o.total::text, o.status, w.pay_method, w.contact_phone AS phone, w.delivery_address AS address, w.created_at::text
         FROM shop_order w JOIN sales_order o ON o.id = w.order_id JOIN party c ON c.id = o.customer_id ORDER BY w.created_at DESC LIMIT $1`, [Math.min(limit, 500)],
    )).rows as never;
  });
}

