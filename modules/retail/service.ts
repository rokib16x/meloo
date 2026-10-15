import { randomBytes } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import type { Tx } from "@/platform/db/pool";
import { emit } from "@/platform/events";
import { assertCan, can, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const BARCODE = "retail.barcode";
const LIST = "retail.pricelist";

function friendly(err: unknown): never {
  const u = uniqueViolation(err) ?? "";
  if (u.includes("retail_barcode") && u.includes("code")) throw new UserError("That barcode is already used.");
  if (u.includes("one_default_list")) throw new UserError("There is already a default price list. Make it non-default first.");
  if (u.includes("retail_price_list") && u.includes("name")) throw new UserError("A price list with that name already exists.");
  throw err;
}

export interface BarcodeRow { id: string; product_id: string; product_name: string; code: string; pack_qty: string; label: string | null }

export async function addBarcode(ctx: Ctx, input: { productId: string; code: string; packQty?: string; label?: string }): Promise<{ id: string }> {
  const d = check(z.object({ productId: uuid("Choose a product."), code: z.string().trim().min(3, "A barcode needs at least 3 characters.").max(64), packQty: quantity.default("1"), label: z.string().trim().max(60).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BARCODE, "create");
    // A code can't point at two products: not here, and not on another product's own barcode field.
    const clash = await tx.query("SELECT name FROM product WHERE barcode = $1 AND id <> $2", [d.code, d.productId]);
    if (clash.rows[0]) throw new UserError(`That barcode is already on ${clash.rows[0].name}.`);
    const r = await tx.query("INSERT INTO retail_barcode (tenant_id, product_id, code, pack_qty, label) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.tenantId, d.productId, d.code, d.packQty, d.label ?? null]);
    return { id: r.rows[0].id as string };
  }).catch(friendly);
}

export async function removeBarcode(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BARCODE, "delete");
    await tx.query("DELETE FROM retail_barcode WHERE id = $1", [id]);
  });
}

export async function listBarcodes(ctx: Ctx, productId?: string): Promise<BarcodeRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BARCODE, "read");
    const r = await tx.query("SELECT b.id, b.product_id, p.name AS product_name, b.code, b.pack_qty::text AS pack_qty, b.label FROM retail_barcode b JOIN product p ON p.id = b.product_id WHERE ($1::uuid IS NULL OR b.product_id = $1) ORDER BY p.name, b.code", [productId ?? null]);
    return r.rows;
  });
}

export interface PriceList { id: string; name: string; is_default: boolean; starts_on: string | null; ends_on: string | null; is_active: boolean; prices: number; customers: number }

export async function createPriceList(ctx: Ctx, input: { name: string; isDefault?: boolean; startsOn?: string; endsOn?: string }): Promise<{ id: string }> {
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD.").optional().or(z.literal("").transform(() => undefined));
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").max(80), isDefault: z.boolean().default(false), startsOn: date, endsOn: date }), input, UserError);
  if (d.startsOn && d.endsOn && d.startsOn > d.endsOn) throw new UserError("The list can't end before it starts.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LIST, "create");
    const r = await tx.query("INSERT INTO retail_price_list (tenant_id, name, is_default, starts_on, ends_on) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.tenantId, d.name, d.isDefault, d.startsOn ?? null, d.endsOn ?? null]);
    return { id: r.rows[0].id as string };
  }).catch(friendly);
}

export async function setListActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LIST, "write");
    await tx.query("UPDATE retail_price_list SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

export async function listPriceLists(ctx: Ctx): Promise<PriceList[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LIST, "read");
    const r = await tx.query(
      `SELECT l.id, l.name, l.is_default, l.starts_on::text AS starts_on, l.ends_on::text AS ends_on, l.is_active,
              (SELECT count(*)::int FROM retail_price p WHERE p.list_id = l.id) AS prices, (SELECT count(*)::int FROM retail_customer_list c WHERE c.list_id = l.id) AS customers
         FROM retail_price_list l ORDER BY l.is_default DESC, l.name`,
    );
    return r.rows;
  });
}

/** Set the price of a product on a list, optionally from a minimum quantity ("12 or more: 90 each"). Setting it again replaces it. */
export async function setPrice(ctx: Ctx, input: { listId: string; productId: string; minQty?: string; price: string }): Promise<void> {
  const d = check(z.object({ listId: uuid("Choose a price list."), productId: uuid("Choose a product."), minQty: quantity.default("1"), price: unitPrice }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LIST, "write");
    await tx.query("INSERT INTO retail_price (tenant_id, list_id, product_id, min_qty, price) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id, list_id, product_id, min_qty) DO UPDATE SET price = EXCLUDED.price", [ctx.tenantId, d.listId, d.productId, d.minQty, d.price]);
  });
}

export async function removePrice(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LIST, "write");
    await tx.query("DELETE FROM retail_price WHERE id = $1", [id]);
  });
}

export interface PriceRow { id: string; product_id: string; product_name: string; sku: string; min_qty: string; price: string; base_price: string }

export async function listPrices(ctx: Ctx, listId: string): Promise<PriceRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LIST, "read");
    const r = await tx.query("SELECT r.id, r.product_id, p.name AS product_name, p.sku, r.min_qty::text AS min_qty, r.price::text AS price, p.sale_price::text AS base_price FROM retail_price r JOIN product p ON p.id = r.product_id WHERE r.list_id = $1 ORDER BY p.name, r.min_qty", [listId]);
    return r.rows;
  });
}

/** Put a customer on a price list, or take them off (listId null). */
export async function assignCustomerList(ctx: Ctx, partyId: string, listId: string | null): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LIST, "write");
    if (!listId) await tx.query("DELETE FROM retail_customer_list WHERE party_id = $1", [partyId]);
    else await tx.query("INSERT INTO retail_customer_list (tenant_id, party_id, list_id) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, party_id) DO UPDATE SET list_id = EXCLUDED.list_id", [ctx.tenantId, partyId, listId]);
  });
}



// ---------------------------------------------------------------- promotions

const PROMO = "retail.promo";
const LOYALTY = "retail.loyalty";

export interface Promo { id: string; code: string | null; max_uses: number | null; uses: number; name: string; product_id: string; product_name: string; kind: "percent" | "amount"; value: string; min_qty: string; starts_on: string | null; ends_on: string | null; is_active: boolean }

export async function createPromo(ctx: Ctx, input: { code?: string; maxUses?: number; name: string; productId: string; kind: "percent" | "amount"; value: string; minQty?: string; startsOn?: string; endsOn?: string }): Promise<void> {
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD.").optional().or(z.literal("").transform(() => undefined));
  const d = check(z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, "A coupon code is 3 to 30 letters, numbers or dashes.").optional().or(z.literal("").transform(() => undefined)), maxUses: z.number().int().min(1).optional(), name: z.string().trim().min(1, "Enter a name.").max(80), productId: uuid("Choose a product."), kind: z.enum(["percent", "amount"]), value: quantity, minQty: quantity.default("1"), startsOn: date, endsOn: date }), input, UserError);
  if (d.kind === "percent" && Number(d.value) > 100) throw new UserError("A percentage can't be more than 100.");
  if (d.startsOn && d.endsOn && d.startsOn > d.endsOn) throw new UserError("The promotion can't end before it starts.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROMO, "create");
    await tx.query("INSERT INTO retail_promo (tenant_id, name, product_id, kind, value, min_qty, starts_on, ends_on, code, max_uses) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [ctx.tenantId, d.name, d.productId, d.kind, d.value, d.minQty, d.startsOn ?? null, d.endsOn ?? null, d.code ?? null, d.maxUses ?? null]);
  }).catch((e) => {
    if (uniqueViolation(e)) throw new UserError("That coupon code is already used.");
    throw e;
  });
}

export async function setPromoActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROMO, "write");
    await tx.query("UPDATE retail_promo SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

export async function deletePromo(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROMO, "delete");
    await tx.query("DELETE FROM retail_promo WHERE id = $1", [id]);
  });
}

export async function listPromos(ctx: Ctx): Promise<Promo[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PROMO, "read");
    return (await tx.query("SELECT r.id, r.code, r.max_uses, (SELECT count(*)::int FROM retail_coupon_use u WHERE u.promo_id = r.id) AS uses, r.name, r.product_id, p.name AS product_name, r.kind, r.value::text, r.min_qty::text, r.starts_on::text, r.ends_on::text, r.is_active FROM retail_promo r JOIN product p ON p.id = r.product_id ORDER BY r.is_active DESC, r.name")).rows;
  });
}

// ---------------------------------------------------------------- loyalty

export interface LoyaltySetting { enabled: boolean; spend_per_point: string; point_value: string }

export async function getLoyaltySetting(ctx: Ctx): Promise<LoyaltySetting> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LOYALTY, "read");
    const r = await tx.query("SELECT enabled, spend_per_point::text, point_value::text FROM retail_loyalty_setting");
    return r.rows[0] ?? { enabled: false, spend_per_point: "100.0000", point_value: "1.0000" };
  });
}

export async function saveLoyaltySetting(ctx: Ctx, input: { enabled: boolean; spendPerPoint: string; pointValue: string }): Promise<void> {
  const d = check(z.object({ enabled: z.boolean(), spendPerPoint: quantity, pointValue: unitPrice }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LOYALTY, "write");
    await tx.query(
      `INSERT INTO retail_loyalty_setting (tenant_id, enabled, spend_per_point, point_value) VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id) DO UPDATE SET enabled = EXCLUDED.enabled, spend_per_point = EXCLUDED.spend_per_point, point_value = EXCLUDED.point_value`,
      [ctx.tenantId, d.enabled, d.spendPerPoint, d.pointValue],
    );
  });
}

export interface LoyaltyBalance { party_id: string; name: string; points: number; value: string }

/** Customers with points, biggest first. `value` is what the points are worth as a discount. */
export async function loyaltyBalances(ctx: Ctx): Promise<LoyaltyBalance[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LOYALTY, "read");
    const r = await tx.query(
      `SELECT e.party_id, p.name, sum(e.points)::int AS points, round(sum(e.points) * COALESCE((SELECT point_value FROM retail_loyalty_setting), 1), 2)::text AS value
         FROM retail_loyalty_entry e JOIN party p ON p.id = e.party_id GROUP BY e.party_id, p.name HAVING sum(e.points) <> 0 ORDER BY sum(e.points) DESC, p.name`,
    );
    return r.rows;
  });
}

/** A person spends points (gives a discount by hand) or corrects a balance. Points can't be spent below zero. */
export async function adjustLoyalty(ctx: Ctx, input: { partyId: string; points: number; reason: "redeem" | "adjust"; note?: string }): Promise<void> {
  const d = check(z.object({ partyId: uuid("Choose a customer."), points: z.number().int("Points are whole numbers.").refine((n) => n !== 0, "Enter a number of points."), reason: z.enum(["redeem", "adjust"]), note: z.string().trim().max(200).optional() }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, LOYALTY, "create");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`loyalty:${d.partyId}`]);
    const bal = (await tx.query("SELECT COALESCE(sum(points), 0)::int AS n FROM retail_loyalty_entry WHERE party_id = $1", [d.partyId])).rows[0].n as number;
    const points = d.reason === "redeem" ? -Math.abs(d.points) : d.points;
    if (bal + points < 0) throw new UserError(`They only have ${bal} points.`);
    await tx.query("INSERT INTO retail_loyalty_entry (tenant_id, party_id, points, reason, note, created_by) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, d.partyId, points, d.reason, d.note ?? null, ctx.userId]);
  });
}

// ---------------------------------------------------------------- gift cards

const GIFT = "retail.giftcard";
export interface GiftCard { id: string; code: string; party_name: string | null; is_active: boolean; balance: string; created_at: string }
/** Told to accounting (when it is installed) so the money taken for a card is held as what the shop owes, not as income. */
export interface GiftIssued { cardId: string; code: string; amount: string; method: "cash" | "card" | "mobile"; outletId: string }

const newCode = () => {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(12);
  const part = (o: number) => Array.from({ length: 4 }, (_, i) => alphabet[bytes[o + i]! % alphabet.length]).join("");
  return `${part(0)}-${part(4)}-${part(8)}`;
};

/** Sell a gift card: a new code loaded with an amount paid by cash, card or mobile at an outlet. The code is shown once to hand over. */
export async function issueGiftCard(ctx: Ctx, input: { amount: string; method: string; outletId: string; partyId?: string }): Promise<{ id: string; code: string }> {
  const d = check(z.object({ amount: z.string().trim().regex(/^\d{1,12}(\.\d{1,2})?$/, "Enter an amount like 500 or 500.50.").refine((v) => Number(v) > 0, "Enter an amount above zero."), method: z.enum(["cash", "card", "mobile"]), outletId: uuid("Choose the outlet."), partyId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)) }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, GIFT, "create");
    const code = newCode();
    const card = (await tx.query("INSERT INTO retail_gift_card (tenant_id, code, party_id, created_by) VALUES ($1,$2,$3,$4) RETURNING id", [ctx.tenantId, code, d.partyId ?? null, ctx.userId])).rows[0];
    await tx.query("INSERT INTO retail_gift_entry (tenant_id, card_id, amount, reason, created_by) VALUES ($1,$2,$3,'issue',$4)", [ctx.tenantId, card.id, d.amount, ctx.userId]);
    await emit<GiftIssued>(tx, ctx, "giftcard.issued", { cardId: card.id, code, amount: d.amount, method: d.method, outletId: d.outletId });
    return { id: card.id as string, code };
  });
}

export async function listGiftCards(ctx: Ctx): Promise<GiftCard[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, GIFT, "read");
    return (
      await tx.query(
        `SELECT c.id, c.code, p.name AS party_name, c.is_active, c.created_at::text, COALESCE((SELECT sum(amount) FROM retail_gift_entry e WHERE e.card_id = c.id), 0)::numeric(20,2)::text AS balance
           FROM retail_gift_card c LEFT JOIN party p ON p.id = c.party_id ORDER BY c.created_at DESC LIMIT 300`,
      )
    ).rows;
  });
}

/** What is left on a card, for the till and the counter. Null for a code that doesn't exist or is switched off. */
export async function giftBalance(ctx: Ctx, code: string): Promise<string | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    // The person at the till needs to check a card even without the manager's rights.
    if (!(await can(tx, ctx, catalogue, GIFT, "read"))) await assertCan(tx, ctx, catalogue, "pos.order", "create");
    const r = await tx.query("SELECT COALESCE((SELECT sum(amount) FROM retail_gift_entry e WHERE e.card_id = c.id), 0)::numeric(20,2)::text AS b FROM retail_gift_card c WHERE c.code = $1 AND c.is_active", [code.trim().toUpperCase()]);
    return (r.rows[0]?.b as string | undefined) ?? null;
  });
}

export async function setGiftCardActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, GIFT, "write");
    await tx.query("UPDATE retail_gift_card SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

/** Loyalty: what a customer's points are worth and how many they have, for the till. */
export async function loyaltyFor(ctx: Ctx, partyId: string): Promise<{ enabled: boolean; points: number; pointValue: string } | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    if (!(await can(tx, ctx, catalogue, LOYALTY, "read")) && !(await can(tx, ctx, catalogue, "pos.order", "create"))) return null;
    const set = (await tx.query("SELECT enabled, point_value::text FROM retail_loyalty_setting")).rows[0];
    if (!set?.enabled) return { enabled: false, points: 0, pointValue: "0" };
    const pts = (await tx.query("SELECT COALESCE(sum(points), 0)::int AS n FROM retail_loyalty_entry WHERE party_id = $1", [partyId])).rows[0].n as number;
    return { enabled: true, points: pts, pointValue: set.point_value as string };
  });
}


// ---------------------------------------------------------------- pricing (shared by the till and by sales orders)

/**
 * The price for a product and quantity: the customer's own price list first, then the default list, the biggest quantity break
 * reached; then the best promotion on top. `base` is what it costs when nothing applies (the product's own price).
 */
export async function retailPriceTx(tx: Tx, productId: string, qty: string, customerId: string | null, base: string, coupons: string[] = []): Promise<string> {
  let price = base;
  const r = await tx.query(
    `WITH mine AS (SELECT list_id FROM retail_customer_list WHERE party_id = $3)
     SELECT pr.price::text AS price
       FROM retail_price pr JOIN retail_price_list l ON l.id = pr.list_id
      WHERE pr.product_id = $1 AND pr.min_qty <= $2::numeric AND l.is_active
        AND (l.starts_on IS NULL OR l.starts_on <= current_date) AND (l.ends_on IS NULL OR l.ends_on >= current_date)
        AND (l.is_default OR l.id IN (SELECT list_id FROM mine))
      ORDER BY (l.id IN (SELECT list_id FROM mine)) DESC, pr.min_qty DESC LIMIT 1`,
    [productId, qty, customerId],
  );
  if (r.rows[0]) price = r.rows[0].price as string;
  const promo = await tx.query(
    `SELECT CASE kind WHEN 'percent' THEN round($3::numeric * (1 - value / 100), 4) ELSE greatest($3::numeric - value, 0) END::text AS price
       FROM retail_promo
      WHERE product_id = $1 AND is_active AND min_qty <= $2::numeric
        AND (code IS NULL OR code = ANY($4::text[]))
        AND (max_uses IS NULL OR (SELECT count(*) FROM retail_coupon_use u WHERE u.promo_id = retail_promo.id) < max_uses)
        AND (starts_on IS NULL OR starts_on <= current_date) AND (ends_on IS NULL OR ends_on >= current_date)
      ORDER BY CASE kind WHEN 'percent' THEN round($3::numeric * (1 - value / 100), 4) ELSE greatest($3::numeric - value, 0) END LIMIT 1`,
    [productId, qty, price, coupons],
  );
  return (promo.rows[0]?.price as string | undefined) ?? price;
}
