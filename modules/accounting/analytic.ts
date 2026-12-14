import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ACCOUNT = "accounting.account";

export interface AnalyticModel {
  id: string;
  dimension_id: string;
  dimension: string;
  account_id: string | null;
  account: string | null;
  party_id: string | null;
  party: string | null;
  distribution: { valueId: string; share: string; name: string }[];
  is_active: boolean;
}

const modelInput = z.object({
  dimensionId: z.string().uuid("Choose a tag category."),
  accountId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  partyId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  distribution: z
    .array(z.object({ valueId: z.string().uuid("Choose a tag on every row."), share: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter each share as a percentage like 60 or 33.33.") }))
    .min(1, "Add at least one tag.")
    .max(20),
});

/** Distribution models, active first, with the names of what they match and the tags they share a line between. */
export async function listAnalyticModels(ctx: Ctx): Promise<AnalyticModel[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ACCOUNT, "read");
    const r = await tx.query(
      `SELECT m.id, m.dimension_id, d.name AS dimension, m.account_id, CASE WHEN a.id IS NULL THEN NULL ELSE a.code || ' ' || a.name END AS account,
              m.party_id, p.name AS party, m.is_active,
              (SELECT COALESCE(json_agg(json_build_object('valueId', x->>'valueId', 'share', x->>'share', 'name', v.name) ORDER BY (x->>'share')::numeric DESC), '[]')
                 FROM jsonb_array_elements(m.distribution) x LEFT JOIN analytic_value v ON v.id = (x->>'valueId')::uuid) AS distribution
         FROM analytic_model m JOIN analytic_dimension d ON d.id = m.dimension_id
         LEFT JOIN account a ON a.id = m.account_id LEFT JOIN party p ON p.id = m.party_id
        ORDER BY m.is_active DESC, d.name, a.code NULLS LAST, p.name NULLS LAST`,
    );
    return r.rows;
  });
}

/** Add a distribution model. Shares add up to 100; the tags belong to the category; one active model per category and match. */
export async function saveAnalyticModel(ctx: Ctx, raw: z.input<typeof modelInput>): Promise<{ id: string }> {
  const d = check(modelInput, raw, UserError);
  if (!d.accountId && !d.partyId) throw new UserError("Choose an account, a customer or supplier, or both.");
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
    if (d.accountId) {
      const a = (await tx.query("SELECT type FROM account WHERE id = $1", [d.accountId])).rows[0];
      if (!a || (a.type !== "income" && a.type !== "expense")) throw new UserError("Models apply to income and expense accounts only.");
    }
    const r = await tx.query(
      `INSERT INTO analytic_model (tenant_id, dimension_id, account_id, party_id, distribution, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [ctx.tenantId, d.dimensionId, d.accountId ?? null, d.partyId ?? null, JSON.stringify(d.distribution), ctx.userId],
    ).catch((e: { code?: string }) => {
      if (e.code === "23505") throw new UserError("There is already an active model for this category with the same account and partner. Turn it off first.");
      throw e;
    });
    return { id: r.rows[0].id as string };
  });
}

/** Turn a model off (lines written from now on are no longer tagged by it; lines already written keep their tags) or back on. */
export async function setAnalyticModelActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ACCOUNT, "configure", null);
    const r = await tx.query("UPDATE analytic_model SET is_active = $2 WHERE id = $1", [id, active]).catch((e: { code?: string }) => {
      if (e.code === "23505") throw new UserError("There is already an active model for this category with the same account and partner. Turn it off first.");
      throw e;
    });
    if (!r.rowCount) throw new UserError("That model doesn't exist.");
  });
}
