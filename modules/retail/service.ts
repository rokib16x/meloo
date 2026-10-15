import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check, quantity, unitPrice, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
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


