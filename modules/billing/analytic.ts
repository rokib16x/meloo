import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ACCOUNT = "accounting.account";

export type Share = { valueId: string; share: string };

export interface ProductModel {
  id: string;
  dimension_id: string;
  dimension: string;
  product_id: string;
  product: string;
  distribution: (Share & { name: string })[];
  is_active: boolean;
}

const input = z.object({
  dimensionId: z.string().uuid("Choose a tag category."),
  productId: z.string().uuid("Choose a product."),
  distribution: z
    .array(z.object({ valueId: z.string().uuid("Choose a tag on every row."), share: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter each share as a percentage like 60 or 33.33.") }))
    .min(1, "Add at least one tag.")
    .max(20),
});

/** Models matched by product (invoice and bill lines), active first. */
export async function listProductModels(ctx: Ctx): Promise<ProductModel[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ACCOUNT, "read");
    const r = await tx.query(
      `SELECT m.id, m.dimension_id, d.name AS dimension, m.product_id, pr.name AS product, m.is_active,
              (SELECT COALESCE(json_agg(json_build_object('valueId', x->>'valueId', 'share', x->>'share', 'name', v.name) ORDER BY (x->>'share')::numeric DESC), '[]')
                 FROM jsonb_array_elements(m.distribution) x LEFT JOIN analytic_value v ON v.id = (x->>'valueId')::uuid) AS distribution
         FROM analytic_product_model m JOIN analytic_dimension d ON d.id = m.dimension_id JOIN product pr ON pr.id = m.product_id
        ORDER BY m.is_active DESC, d.name, pr.name`,
    );
    return r.rows;
  });
}

export async function saveProductModel(ctx: Ctx, raw: z.input<typeof input>): Promise<{ id: string }> {
  const d = check(input, raw, UserError);
  if (new Set(d.distribution.map((x) => x.valueId)).size !== d.distribution.length) throw new UserError("A tag can be named only once in a split.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    const ok = (await tx.query(
      `SELECT sum(x.share::numeric) = 100 AS shares,
              bool_and(EXISTS (SELECT 1 FROM analytic_value v WHERE v.id = x.value_id::uuid AND v.dimension_id = $2 AND v.is_active)) AS tags
         FROM unnest($1::text[], $3::text[]) AS x(share, value_id)`,
      [d.distribution.map((x) => x.share), d.dimensionId, d.distribution.map((x) => x.valueId)],
    )).rows[0];
    if (!ok.shares) throw new UserError("The shares of a split must add up to 100%.");
    if (!ok.tags) throw new UserError("Choose tags of the chosen category.");
    if (!(await tx.query("SELECT 1 FROM product WHERE id = $1", [d.productId])).rowCount) throw new UserError("That product doesn't exist.");
    const r = await tx.query(
      "INSERT INTO analytic_product_model (tenant_id, dimension_id, product_id, distribution, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [ctx.tenantId, d.dimensionId, d.productId, JSON.stringify(d.distribution), ctx.userId],
    ).catch((e: { code?: string }) => {
      if (e.code === "23505") throw new UserError("There is already an active model for this category and product. Turn it off first.");
      throw e;
    });
    return { id: r.rows[0].id as string };
  });
}

export async function setProductModelActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    const r = await tx.query("UPDATE analytic_product_model SET is_active = $2 WHERE id = $1", [id, active]).catch((e: { code?: string }) => {
      if (e.code === "23505") throw new UserError("There is already an active model for this category and product. Turn it off first.");
      throw e;
    });
    if (!r.rowCount) throw new UserError("That model doesn't exist.");
  });
}

/** Active product models whose tags are all still active: product id -> dimension id -> shares. */
export async function productModelsTx(tx: Tx): Promise<Map<string, Map<string, Share[]>>> {
  const r = await tx.query(
    `SELECT m.product_id, m.dimension_id, m.distribution FROM analytic_product_model m
      WHERE m.is_active AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(m.distribution) x LEFT JOIN analytic_value v ON v.id = (x->>'valueId')::uuid WHERE v.id IS NULL OR NOT v.is_active)`,
  );
  const out = new Map<string, Map<string, Share[]>>();
  for (const row of r.rows) {
    const m = out.get(row.product_id) ?? new Map<string, Share[]>();
    m.set(row.dimension_id, row.distribution as Share[]);
    out.set(row.product_id, m);
  }
  return out;
}
