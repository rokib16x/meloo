import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, insertRow } from "@/platform/data/crud";
import { check, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const PUTAWAY = "inventory.putaway";

export interface PutawayRule { id: string; from_location_id: string; from_name: string; product_id: string | null; product_name: string | null; category_id: string | null; category_name: string | null; to_location_id: string; to_name: string }

/**
 * Where goods received at `locationId` should really go: the product's own rule first, then its category's, then a rule for everything.
 * The destination must be an active place of the same owner (client stock never mixes with the company's). Without a rule the place stays as it is.
 */
export async function resolvePutawayTx(tx: Tx, productId: string, categoryId: string | null, locationId: string): Promise<string> {
  const r = await tx.query(
    `SELECT r.to_location_id FROM putaway_rule r JOIN location f ON f.id = r.from_location_id JOIN location t ON t.id = r.to_location_id
      WHERE r.from_location_id = $1 AND t.kind = 'internal' AND t.is_active AND t.owner_party_id IS NOT DISTINCT FROM f.owner_party_id
        AND (r.product_id = $2 OR ($3::uuid IS NOT NULL AND r.category_id = $3) OR (r.product_id IS NULL AND r.category_id IS NULL))
      ORDER BY (r.product_id IS NOT NULL) DESC, (r.category_id IS NOT NULL) DESC LIMIT 1`,
    [locationId, productId, categoryId],
  );
  return (r.rows[0]?.to_location_id as string | undefined) ?? locationId;
}

export async function listPutawayRules(ctx: Ctx): Promise<PutawayRule[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PUTAWAY, "read");
    return (await tx.query(
      `SELECT r.id, r.from_location_id, f.name AS from_name, r.product_id, p.name AS product_name, r.category_id, c.name AS category_name, r.to_location_id, t.name AS to_name
         FROM putaway_rule r JOIN location f ON f.id = r.from_location_id JOIN location t ON t.id = r.to_location_id LEFT JOIN product p ON p.id = r.product_id LEFT JOIN product_category c ON c.id = r.category_id
        ORDER BY f.name, (r.product_id IS NULL), (r.category_id IS NULL), p.name, c.name`,
    )).rows as PutawayRule[];
  });
}

const ruleInput = z.object({
  fromLocationId: uuid("Choose where goods are received."),
  toLocationId: uuid("Choose where they should go."),
  productId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  categoryId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
});

export async function addPutawayRule(ctx: Ctx, raw: z.input<typeof ruleInput>): Promise<string> {
  const d = check(ruleInput, raw, UserError);
  if (d.productId && d.categoryId) throw new UserError("Choose a product or a category, not both.");
  if (d.fromLocationId === d.toLocationId) throw new UserError("Those are the same place.");
  return withTenant(ctx.tenantId, async (tx) => {
    const locs = (await tx.query("SELECT id, kind, is_active, owner_party_id FROM location WHERE id = ANY($1::uuid[])", [[d.fromLocationId, d.toLocationId]])).rows;
    const to = locs.find((l) => l.id === d.toLocationId);
    const from = locs.find((l) => l.id === d.fromLocationId);
    if (!to || !from || to.kind !== "internal" || from.kind !== "internal") throw new UserError("Both must be stock locations.");
    if (!to.is_active) throw new UserError("The destination is inactive.");
    if ((to.owner_party_id ?? null) !== (from.owner_party_id ?? null)) throw new UserError("Client stock and the company's own stock can't be mixed.");
    // A rule that points back into another rule's source would send goods round in circles.
    const loop = await tx.query("SELECT 1 FROM putaway_rule WHERE from_location_id = $1 AND to_location_id = $2", [d.toLocationId, d.fromLocationId]);
    if (loop.rowCount) throw new UserError("That would send goods back and forth between the two places.");
    const row = await insertRow<{ id: string }>(tx, ctx, catalogue, PUTAWAY, { from_location_id: d.fromLocationId, to_location_id: d.toLocationId, product_id: d.productId ?? null, category_id: d.categoryId ?? null });
    return row.id;
  }).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("There is already a rule like that for this place.");
    throw e;
  });
}

export async function deletePutawayRule(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, PUTAWAY, id));
}
