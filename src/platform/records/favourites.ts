import { withTenant } from "../db/tx";
import { UserError } from "../errors";
import type { Ctx } from "../security/authorize";

export interface Favourite { id: string; name: string; query: string; is_shared: boolean; mine: boolean; owner: string | null }

const validBase = (b: string) => /^\/[A-Za-z0-9/_-]*$/.test(b) && b.length <= 120;

/** My favourites for a screen, then the ones other people shared. */
export async function listFavourites(ctx: Ctx, base: string): Promise<Favourite[]> {
  if (!validBase(base)) return [];
  return withTenant(ctx.tenantId, async (tx) => {
    const r = await tx.query(
      `SELECT s.id, s.name, s.query, s.is_shared, s.user_id = $2 AS mine, u.name AS owner FROM saved_search s JOIN app_user u ON u.id = s.user_id
        WHERE s.base = $1 AND (s.user_id = $2 OR s.is_shared) ORDER BY (s.user_id = $2) DESC, lower(s.name)`,
      [base, ctx.userId],
    );
    return r.rows as Favourite[];
  });
}

/** Save the current search under a name. Saving under an existing name replaces it. `query` is the part of the address after "?". */
export async function saveFavourite(ctx: Ctx, input: { base: string; name: string; query: string; shared?: boolean }): Promise<void> {
  const name = input.name.trim();
  if (!name) throw new UserError("Give this search a name.");
  if (name.length > 60) throw new UserError("That name is too long (60 characters at most).");
  if (!validBase(input.base)) throw new UserError("That screen can't have favourites.");
  const query = input.query.replace(/^\?/, "");
  if (query.length > 500 || /[\s<>"']/.test(query)) throw new UserError("That search can't be saved.");
  await withTenant(ctx.tenantId, (tx) =>
    tx.query(
      `INSERT INTO saved_search (tenant_id, user_id, base, name, query, is_shared) VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (tenant_id, user_id, base, name) DO UPDATE SET query = EXCLUDED.query, is_shared = EXCLUDED.is_shared`,
      [ctx.tenantId, ctx.userId, input.base, name, query, input.shared === true],
    ),
  );
}

export async function deleteFavourite(ctx: Ctx, id: string): Promise<void> {
  const r = await withTenant(ctx.tenantId, (tx) => tx.query("DELETE FROM saved_search WHERE id = $1 AND user_id = $2", [id, ctx.userId]));
  if (r.rowCount !== 1) throw new UserError("You can only remove your own favourites.");
}
