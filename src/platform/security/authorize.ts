import type { Tx } from "../db/pool";
import type { Catalogue } from "../modules/catalogue";
import type { Predicate } from "../modules/types";
import { compilePredicate } from "./predicate";

export interface Ctx {
  tenantId: string;
  userId: string;
}

export class ForbiddenError extends Error {
  constructor(entity: string, action: string) {
    super(`Not allowed: ${action} on ${entity}`);
    this.name = "ForbiddenError";
  }
}

const STANDARD = new Set(["read", "write", "create", "delete"]);

/**
 * Groups the user holds through their roles, plus everything those groups imply. Only active modules count.
 * A role assigned to one outlet or region only grants groups marked `scopable`; everything else needs a company-wide assignment.
 */
export async function effectiveGroups(tx: Tx, userId: string): Promise<{ id: string; key: string }[]> {
  const { rows } = await tx.query(
    `WITH RECURSIVE g(group_id, company_wide) AS (
       SELECT rg.group_id, ur.scope_id IS NULL
         FROM user_role ur JOIN role_group rg ON rg.role_id = ur.role_id JOIN perm_group pg ON pg.id = rg.group_id
        WHERE ur.user_id = $1 AND (ur.scope_id IS NULL OR pg.scopable)
       UNION
       SELECT i.implied_group_id, g.company_wide
         FROM g JOIN perm_group_implies i ON i.group_id = g.group_id JOIN perm_group pg ON pg.id = i.implied_group_id
        WHERE g.company_wide OR pg.scopable
     )
     SELECT DISTINCT pg.id, pg.key FROM perm_group pg
       JOIN g ON g.group_id = pg.id
       JOIN module_state ms ON ms.module = pg.module AND ms.state = 'installed'`,
    [userId],
  );
  return rows;
}

/** Outlets (the assigned nodes and everything below them) where the user holds any of these groups. */
export async function outletIdsFor(tx: Tx, userId: string, groupIds: string[]): Promise<string[]> {
  if (!groupIds.length) return [];
  const { rows } = await tx.query(
    `WITH RECURSIVE g(scope_id, group_id, company_wide) AS (
       SELECT ur.scope_id, rg.group_id, ur.scope_id IS NULL
         FROM user_role ur JOIN role_group rg ON rg.role_id = ur.role_id JOIN perm_group pg ON pg.id = rg.group_id
        WHERE ur.user_id = $1 AND (ur.scope_id IS NULL OR pg.scopable)
       UNION
       SELECT g.scope_id, i.implied_group_id, g.company_wide
         FROM g JOIN perm_group_implies i ON i.group_id = g.group_id JOIN perm_group pg ON pg.id = i.implied_group_id
        WHERE g.company_wide OR pg.scopable
     )
     SELECT DISTINCT s.id
       FROM (SELECT DISTINCT scope_id FROM g WHERE group_id = ANY($2::uuid[])) r
       CROSS JOIN LATERAL outlet_subtree(COALESCE(r.scope_id, (SELECT id FROM outlet WHERE parent_id IS NULL))) AS s(id)`,
    [userId, groupIds],
  );
  return rows.map((r) => r.id as string);
}

/** Does the user hold this group (directly or through a higher group that implies it)? */
export async function hasGroup(tx: Tx, userId: string, groupKey: string): Promise<boolean> {
  return (await effectiveGroups(tx, userId)).some((g) => g.key === groupKey);
}

export async function assertGroup(tx: Tx, userId: string, groupKey: string): Promise<void> {
  if (!(await hasGroup(tx, userId, groupKey))) throw new ForbiddenError(groupKey, "use");
}

async function moduleActive(tx: Tx, module: string): Promise<boolean> {
  const r = await tx.query("SELECT 1 FROM module_state WHERE module = $1 AND state = 'installed'", [module]);
  return r.rowCount === 1;
}

/** Groups the user holds that grant this action on this entity. Empty means not allowed. */
export async function grantingGroups(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, action: string): Promise<string[]> {
  const module = cat.entityModule(entity);
  if (!module || !(await moduleActive(tx, module))) return [];
  const groups = await effectiveGroups(tx, ctx.userId);
  if (!groups.length) return [];
  const { rows } = await tx.query(
    "SELECT group_id, can_read, can_write, can_create, can_delete, actions FROM acl WHERE entity = $1 AND group_id = ANY($2::uuid[])",
    [entity, groups.map((g) => g.id)],
  );
  return rows
    .filter((r) => {
      if (!STANDARD.has(action)) return (r.actions as string[]).includes(action);
      return { read: r.can_read, write: r.can_write, create: r.can_create, delete: r.can_delete }[action as "read"];
    })
    .map((r) => r.group_id as string);
}

/**
 * Layers 1 and 3: the owning module must be installed and active, and one of the user's groups
 * must grant the action. Deny by default; unknown entities are denied.
 */
export async function can(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, action: string): Promise<boolean> {
  return (await grantingGroups(tx, ctx, cat, entity, action)).length > 0;
}

export async function assertCan(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, action: string): Promise<void> {
  if (!(await can(tx, ctx, cat, entity, action))) throw new ForbiddenError(entity, action);
}

/**
 * Layer 4: record rules. Global rules are AND-ed. Rules attached to groups the user holds are OR-ed
 * (the most permissive group wins); if none of the user's groups has a rule, only global rules apply.
 */
export async function scopedWhere(
  tx: Tx,
  ctx: Ctx,
  cat: Catalogue,
  entity: string,
  action: "read" | "write" | "delete",
  startIndex = 1,
): Promise<{ sql: string; params: unknown[] }> {
  const groupIds = (await effectiveGroups(tx, ctx.userId)).map((g) => g.id);
  const { rows } = await tx.query(
    "SELECT group_id, predicate FROM record_rule WHERE entity = $1 AND $2 = ANY(applies_to)",
    [entity, action],
  );
  const refs = { "$user.id": ctx.userId, "$tenant.id": ctx.tenantId };
  const params: unknown[] = [];
  const compile = (p: Predicate) => {
    const c = compilePredicate(p, refs, startIndex + params.length);
    params.push(...c.params);
    return c.sql;
  };

  const globals = rows.filter((r) => r.group_id === null).map((r) => compile(r.predicate));
  const mine = rows.filter((r) => r.group_id !== null && groupIds.includes(r.group_id)).map((r) => compile(r.predicate));
  const clauses = [...globals];
  if (mine.length) clauses.push(`(${mine.join(" OR ")})`);

  // Outlet-aware entities are always limited to the outlets the user holds this permission for.
  const outletColumn = cat.entityOutletColumn(entity);
  if (outletColumn) {
    const granting = await grantingGroups(tx, ctx, cat, entity, action);
    const outlets = await outletIdsFor(tx, ctx.userId, granting);
    params.push(outlets);
    clauses.push(`"${outletColumn}" = ANY($${startIndex + params.length - 1}::uuid[])`);
  }
  return { sql: clauses.length ? clauses.join(" AND ") : "TRUE", params };
}

/** A custom action (adjust, reverse, view_cost...) held for this outlet. For entities that are not outlet-aware, pass null. */
export async function canActAt(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, action: string, outletId: string | null): Promise<boolean> {
  const granting = await grantingGroups(tx, ctx, cat, entity, action);
  if (!granting.length) return false;
  if (!cat.entityOutletColumn(entity) || outletId === null) return true;
  return (await outletIdsFor(tx, ctx.userId, granting)).includes(outletId);
}

export async function assertCanActAt(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, action: string, outletId: string | null): Promise<void> {
  if (!(await canActAt(tx, ctx, cat, entity, action, outletId))) throw new ForbiddenError(entity, action);
}

/** Creating a row: the permission must be held for the outlet the new row belongs to. */
export async function assertCanCreateAt(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, outletId: string | null): Promise<void> {
  const granting = await grantingGroups(tx, ctx, cat, entity, "create");
  if (!granting.length) throw new ForbiddenError(entity, "create");
  if (!cat.entityOutletColumn(entity)) return;
  if (!outletId || !(await outletIdsFor(tx, ctx.userId, granting)).includes(outletId)) throw new ForbiddenError(entity, "create");
}

/** Authorise, then read only the rows the user may see. */
export async function selectScoped<T = Record<string, unknown>>(
  tx: Tx,
  ctx: Ctx,
  cat: Catalogue,
  entity: string,
  orderBy = "created_at",
): Promise<T[]> {
  await assertCan(tx, ctx, cat, entity, "read");
  const table = cat.entityTable(entity)!;
  const where = await scopedWhere(tx, ctx, cat, entity, "read");
  const { rows } = await tx.query(`SELECT * FROM "${table}" WHERE ${where.sql} ORDER BY "${orderBy}"`, where.params);
  return rows as T[];
}

/** Authorise a change to one existing row (write or delete) including its record rules. */
export async function assertRowAccess(
  tx: Tx,
  ctx: Ctx,
  cat: Catalogue,
  entity: string,
  action: "write" | "delete",
  rowId: string,
): Promise<void> {
  await assertCan(tx, ctx, cat, entity, action);
  const table = cat.entityTable(entity)!;
  const where = await scopedWhere(tx, ctx, cat, entity, action, 2);
  const r = await tx.query(`SELECT 1 FROM "${table}" WHERE id = $1 AND ${where.sql}`, [rowId, ...where.params]);
  if (r.rowCount !== 1) throw new ForbiddenError(entity, action);
}

/** Layer 2: menus the user may see. Menus of disabled or removed modules never appear. */
export async function visibleMenus(tx: Tx, ctx: Ctx): Promise<{ key: string; label: string; route: string | null; parent_key: string | null }[]> {
  const keys = (await effectiveGroups(tx, ctx.userId)).map((g) => g.key);
  const { rows } = await tx.query(
    `SELECT m.key, m.label, m.route, m.parent_key
       FROM menu m JOIN module_state ms ON ms.module = m.module AND ms.state = 'installed'
      WHERE cardinality(m.group_keys) = 0 OR m.group_keys && $1::text[]
      ORDER BY m.sequence, m.label`,
    [keys],
  );
  return rows;
}
