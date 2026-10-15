import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, listRows, updateRow } from "@/platform/data/crud";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import type { Ctx } from "@/platform/security/authorize";
import { fieldAccessTx, redactRows } from "@/platform/security/fields";
import { catalogue } from "../index";
import { check } from "@/platform/data/validate";
import { IMPORT_MAX_ROWS, parseCsvObjects, yes, type ImportResult } from "@/platform/csv";

const PRODUCT = "catalog.product";
const CATEGORY = "catalog.category";
const UOM = "catalog.uom";

export interface Uom {
  id: string;
  category_id: string;
  name: string;
  ratio: string;
  is_base: boolean;
}
export interface Category {
  id: string;
  name: string;
}
export interface Product {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  description: string | null;
  kind: "goods" | "service";
  category_id: string | null;
  uom_id: string;
  /** numeric columns arrive as strings so no precision is lost; never turn money into a float. */
  sale_price: string;
  cost: string;
  tracking: "none" | "lot" | "lot_expiry" | "serial";
  is_active: boolean;
}

// Amounts are text with at most 4 decimals. They travel as strings from the form to Postgres numeric.
const amount = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,16}(\.\d{1,4})?$/.test(v), "Enter an amount like 12.50 (up to 4 decimals, not negative).");

const optionalText = (max: number) =>
  z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional();

export const productInput = z
  .object({
    sku: z.string().trim().min(1, "Enter a product code (SKU).").max(60),
    barcode: optionalText(60),
    name: z.string().trim().min(1, "Enter a name.").max(200),
    description: optionalText(2000),
    kind: z.enum(["goods", "service"]).default("goods"),
    categoryId: z.string().uuid().nullable().optional().or(z.literal("").transform(() => null)),
    uomId: z.string().uuid("Choose a unit."),
    salePrice: amount.default("0"),
    cost: amount.default("0"),
    tracking: z.enum(["none", "lot", "lot_expiry", "serial"]).default("none"),
    isActive: z.boolean().default(true),
  })
  .refine((p) => p.kind === "goods" || p.tracking === "none", { message: "Services can't be tracked by batch.", path: ["tracking"] });
export type ProductInput = z.input<typeof productInput>;

function parse(input: ProductInput) {
  const r = productInput.safeParse(input);
  if (!r.success) throw new UserError(r.error.issues[0]?.message ?? "Check the details and try again.");
  return r.data;
}

function columns(d: ReturnType<typeof parse>): Record<string, unknown> {
  return {
    sku: d.sku,
    barcode: d.barcode ?? null,
    name: d.name,
    description: d.description ?? null,
    kind: d.kind,
    category_id: d.categoryId ?? null,
    uom_id: d.uomId,
    sale_price: d.salePrice,
    cost: d.cost,
    tracking: d.tracking,
    is_active: d.isActive,
  };
}

function friendly(err: unknown): never {
  const u = uniqueViolation(err);
  if (u !== null) {
    if (u.includes("barcode")) throw new UserError("Another product already uses this barcode.");
    if (u.includes("sku")) throw new UserError("Another product already uses this code (SKU).");
    throw new UserError("That name is already used.");
  }
  if (pgCode(err) === "23503") throw new UserError("This is used by other records. Mark products inactive instead of deleting them.");
  throw err;
}

export const createProduct = (ctx: Ctx, input: ProductInput) =>
  withTenant(ctx.tenantId, (tx) => insertRow<Product>(tx, ctx, catalogue, PRODUCT, columns(parse(input)))).catch(friendly);

export const updateProduct = (ctx: Ctx, id: string, input: ProductInput) =>
  withTenant(ctx.tenantId, (tx) => updateRow<Product>(tx, ctx, catalogue, PRODUCT, id, columns(parse(input)), { locked: "ignore" })).catch(friendly);

export const deleteProduct = (ctx: Ctx, id: string) =>
  withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, PRODUCT, id)).catch(friendly);

/** Product as the person may see it: fields hidden by a field rule (the cost, say) are left out. */
export const getProduct = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, async (tx) => (await redactRows(tx, ctx, PRODUCT, [await getRow<Product>(tx, ctx, catalogue, PRODUCT, id)]))[0]!);

/** Which product fields this person can't see or change, so forms can hide or disable them. */
export const productAccess = (ctx: Ctx) => withTenant(ctx.tenantId, (tx) => fieldAccessTx(tx, ctx, PRODUCT));

export function listProducts(ctx: Ctx, f: { q?: string; categoryId?: string; includeInactive?: boolean; page?: number; pageSize?: number } = {}) {
  const size = f.pageSize ?? 25;
  return withTenant(ctx.tenantId, async (tx) => {
    const { hidden } = await fieldAccessTx(tx, ctx, PRODUCT);
    const r = await listRows<Product>(tx, ctx, catalogue, PRODUCT, {
      search: { columns: ["name", "sku", "barcode"].filter((c) => !hidden.includes(c)), q: f.q ?? "" },
      where: { ...(f.categoryId ? { category_id: f.categoryId } : {}), ...(f.includeInactive ? {} : { is_active: true }) },
      orderBy: "name",
      limit: size,
      offset: ((f.page ?? 1) - 1) * size,
    });
    return { ...r, rows: await redactRows(tx, ctx, PRODUCT, r.rows) };
  });
}

// ------------------------------------------------------------------ categories and units

export const listCategories = (ctx: Ctx) =>
  withTenant(ctx.tenantId, (tx) => listRows<Category>(tx, ctx, catalogue, CATEGORY, { orderBy: "name", limit: 500 })).then((r) => r.rows);

export async function createCategory(ctx: Ctx, name: string): Promise<Category> {
  const n = name.trim();
  if (!n) throw new UserError("Enter a category name.");
  return withTenant(ctx.tenantId, (tx) => insertRow<Category>(tx, ctx, catalogue, CATEGORY, { name: n })).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("A category with this name already exists.");
    throw e;
  });
}

export async function deleteCategory(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, CATEGORY, id)).catch((e) => {
    if (pgCode(e) === "23503") throw new UserError("Products still use this category.");
    throw e;
  });
}

export const listUnits = (ctx: Ctx) =>
  withTenant(ctx.tenantId, async (tx) => {
    const { rows } = await listRows<Uom>(tx, ctx, catalogue, UOM, { orderBy: "name", limit: 500 });
    const cats = await tx.query("SELECT id, name FROM uom_category ORDER BY name");
    return { units: rows, categories: cats.rows as { id: string; name: string }[] };
  });

/** Add a unit to an existing kind (e.g. "carton" = 10 kg in Weight). The ratio is relative to the kind's base unit. */
export async function createUnit(ctx: Ctx, input: { categoryId: string; name: string; ratio: string }): Promise<Uom> {
  const name = input.name.trim();
  if (!name) throw new UserError("Enter a unit name.");
  if (!/^\d{1,14}(\.\d{1,10})?$/.test(input.ratio) || Number(input.ratio) <= 0) throw new UserError("Enter how many base units this is, like 10 or 0.25.");
  return withTenant(ctx.tenantId, (tx) =>
    insertRow<Uom>(tx, ctx, catalogue, UOM, { category_id: input.categoryId, name, ratio: input.ratio, is_base: false }),
  ).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("A unit with this name already exists.");
    throw e;
  });
}

/** Convert inside an existing transaction. Exact: the database does the arithmetic. Returns a decimal string. */
export async function convertQty(tx: Tx, qty: string, fromUom: string, toUom: string): Promise<string> {
  try {
    const r = await tx.query("SELECT uom_convert($1::numeric, $2::uuid, $3::uuid) AS q", [qty, fromUom, toUom]);
    return r.rows[0].q as string;
  } catch (e) {
    if ((e as Error).message?.includes("different kinds of unit")) throw new UserError("Those units measure different things and can't be converted.");
    throw e;
  }
}

// ------------------------------------------------------------------ CSV import

/**
 * Create products from CSV text (columns: sku, name, unit, and optionally barcode, kind, category, sale_price, cost, tracking, active).
 * Each row goes through the same checks and permissions as the product form; rows that fail are reported with their line number.
 */
export async function importProducts(ctx: Ctx, text: string): Promise<ImportResult> {
  const rows = parseCsvObjects(text);
  if (rows.length > IMPORT_MAX_ROWS) throw new UserError(`Import at most ${IMPORT_MAX_ROWS} rows at a time.`);
  const [{ units }, cats] = await Promise.all([listUnits(ctx), listCategories(ctx)]);
  const unit = new Map(units.map((u) => [u.name.toLowerCase(), u.id]));
  const cat = new Map(cats.map((c) => [c.name.toLowerCase(), c.id]));
  const result: ImportResult = { created: 0, errors: [] };
  for (const [i, r] of rows.entries()) {
    const line = i + 2;
    try {
      const uomId = unit.get((r.unit ?? "").toLowerCase());
      if (!uomId) throw new UserError(`Unknown unit "${r.unit ?? ""}".`);
      let categoryId: string | null = null;
      if (r.category) {
        categoryId = cat.get(r.category.toLowerCase()) ?? null;
        if (!categoryId) categoryId = (await createCategory(ctx, r.category)).id, cat.set(r.category.toLowerCase(), categoryId);
      }
      await createProduct(ctx, {
        sku: r.sku ?? "", barcode: r.barcode ?? "", name: r.name ?? "", kind: r.kind === "service" ? "service" : "goods", categoryId, uomId,
        salePrice: r.sale_price || "0", cost: r.cost || "0",
        tracking: (["lot", "lot_expiry", "serial"].includes(r.tracking ?? "") ? r.tracking : "none") as "none" | "lot" | "lot_expiry" | "serial",
        isActive: yes(r.active, true),
      });
      result.created++;
    } catch (e) {
      if (!(e instanceof UserError) && !(e instanceof Error && e.name === "ForbiddenError")) throw e;
      result.errors.push(`Line ${line}: ${e.message}`);
    }
  }
  return result;
}

// ------------------------------------------------------------------ variants

const TEMPLATE = "catalog.template";
const MAX_VARIANTS = 200;

export interface ProductTemplate {
  id: string; name: string; base_sku: string; category_id: string | null; uom_id: string; kind: "goods" | "service";
  sale_price: string; cost: string; tracking: "none" | "lot" | "lot_expiry" | "serial"; attributes: Record<string, string[]>; variants: number;
}

const attributesInput = z.record(z.string().trim().min(1).max(40), z.array(z.string().trim().min(1).max(40)).min(1).max(30)).refine((a) => Object.keys(a).length >= 1 && Object.keys(a).length <= 4, "Use between one and four attributes, like Size and Colour.");

/** Every combination of the attribute values, in a stable order: [["S","Red"], ["S","Blue"], ...]. */
function combinations(attrs: Record<string, string[]>): string[][] {
  return Object.values(attrs).reduce<string[][]>((acc, values) => acc.flatMap((a) => values.map((v) => [...a, v])), [[]]);
}
const abbr = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "X";

/** Create the products that don't exist yet for a template's attributes. Existing variants are kept. */
async function generateTx(tx: Tx, ctx: Ctx, t: { id: string; name: string; base_sku: string; category_id: string | null; uom_id: string; kind: string; sale_price: string; cost: string; tracking: string }, attrs: Record<string, string[]>): Promise<number> {
  const names = Object.keys(attrs);
  const combos = combinations(attrs);
  if (combos.length > MAX_VARIANTS) throw new UserError(`That would make ${combos.length} products. The limit is ${MAX_VARIANTS} at a time.`);
  const have = new Set((await tx.query("SELECT variant_label FROM product WHERE template_id = $1", [t.id])).rows.map((r) => r.variant_label as string));
  let made = 0;
  for (const combo of combos) {
    const label = combo.join(", ");
    if (have.has(label)) continue;
    const sku = `${t.base_sku}-${combo.map(abbr).join("-")}`;
    const r = productInput.safeParse({ sku, name: `${t.name} (${label})`, description: names.map((n, i) => `${n}: ${combo[i]}`).join("; "), kind: t.kind, categoryId: t.category_id ?? "", uomId: t.uom_id, salePrice: t.sale_price, cost: t.cost, tracking: t.tracking });
    if (!r.success) throw new UserError(r.error.issues[0]?.message ?? "Check the details and try again.");
    await insertRow<Product>(tx, ctx, catalogue, PRODUCT, { ...columns(r.data), template_id: t.id, variant_label: label });
    made++;
  }
  return made;
}

export async function createTemplate(ctx: Ctx, input: { name: string; baseSku: string; categoryId?: string; uomId: string; kind?: "goods" | "service"; salePrice?: string; cost?: string; tracking?: "none" | "lot" | "lot_expiry" | "serial"; attributes: Record<string, string[]> }): Promise<{ id: string; variants: number }> {
  const d = check(z.object({
    name: z.string().trim().min(1, "Enter a name.").max(180), baseSku: z.string().trim().min(1, "Enter a base code.").max(40).regex(/^[A-Za-z0-9._-]+$/, "Use letters, numbers, dots, dashes and underscores."),
    categoryId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)), uomId: z.string().uuid("Choose a unit."), kind: z.enum(["goods", "service"]).default("goods"),
    salePrice: amount.default("0"), cost: amount.default("0"), tracking: z.enum(["none", "lot", "lot_expiry", "serial"]).default("none"), attributes: attributesInput,
  }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const row = await insertRow<{ id: string }>(tx, ctx, catalogue, TEMPLATE, {
      name: d.name, base_sku: d.baseSku, category_id: d.categoryId ?? null, uom_id: d.uomId, kind: d.kind, sale_price: d.salePrice, cost: d.cost, tracking: d.tracking, attributes: JSON.stringify(d.attributes),
    });
    const variants = await generateTx(tx, ctx, { id: row.id, name: d.name, base_sku: d.baseSku, category_id: d.categoryId ?? null, uom_id: d.uomId, kind: d.kind, sale_price: d.salePrice, cost: d.cost, tracking: d.tracking }, d.attributes);
    return { id: row.id, variants };
  }).catch((e) => {
    const u = uniqueViolation(e);
    if (u?.includes("base_sku")) throw new UserError("Another template already uses that base code.");
    return friendly(e);
  });
}

/** Add more values to a template's attributes (a new size, a new colour) and create the missing combinations. */
export async function addTemplateValues(ctx: Ctx, templateId: string, add: Record<string, string[]>): Promise<number> {
  const more = check(z.record(z.string().trim().min(1).max(40), z.array(z.string().trim().min(1).max(40)).max(30)), add, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const t = await getRow<{ id: string; name: string; base_sku: string; category_id: string | null; uom_id: string; kind: string; sale_price: string; cost: string; tracking: string; attributes: Record<string, string[]> }>(tx, ctx, catalogue, TEMPLATE, templateId);
    const merged: Record<string, string[]> = { ...t.attributes };
    for (const [k, vals] of Object.entries(more)) merged[k] = [...new Set([...(merged[k] ?? []), ...vals])];
    if (Object.keys(merged).length > 4) throw new UserError("A template can have at most four attributes.");
    for (const k of Object.keys(t.attributes)) if (!(k in merged)) merged[k] = t.attributes[k]!;
    if (Object.keys(t.attributes).length && Object.keys(merged).some((k) => !(k in t.attributes))) throw new UserError("Add values to the template's existing attributes. A new attribute would change every existing product.");
    await updateRow(tx, ctx, catalogue, TEMPLATE, templateId, { attributes: JSON.stringify(merged) }, { locked: "ignore" });
    return generateTx(tx, ctx, t, merged);
  }).catch(friendly);
}

export async function listTemplates(ctx: Ctx): Promise<ProductTemplate[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const r = await listRows<ProductTemplate>(tx, ctx, catalogue, TEMPLATE, { orderBy: "name", limit: 500 });
    const counts = new Map((await tx.query("SELECT template_id, count(*)::int AS n FROM product WHERE template_id IS NOT NULL GROUP BY template_id")).rows.map((x) => [x.template_id as string, x.n as number]));
    return r.rows.map((t) => ({ ...t, variants: counts.get(t.id) ?? 0 }));
  });
}

export async function getTemplate(ctx: Ctx, id: string): Promise<{ template: ProductTemplate; variants: { id: string; sku: string; name: string; variant_label: string; is_active: boolean; sale_price: string }[] }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const template = await getRow<ProductTemplate>(tx, ctx, catalogue, TEMPLATE, id);
    const v = await tx.query("SELECT id, sku, name, variant_label, is_active, sale_price::text FROM product WHERE template_id = $1 ORDER BY sku", [id]);
    return { template: { ...template, variants: v.rowCount ?? 0 }, variants: v.rows };
  });
}
