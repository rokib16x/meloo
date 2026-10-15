import type { Tx } from "../db/pool";
import { withTenant } from "../db/tx";
import type { Catalogue } from "../modules/catalogue";
import { effectiveGroups, ForbiddenError, grantingGroups, outletIdsFor, type Ctx } from "../security/authorize";

export class OrgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrgError";
  }
}

export type OutletKind = "company" | "region" | "outlet";

export interface OutletRow {
  id: string;
  parentId: string | null;
  kind: OutletKind;
  name: string;
  code: string | null;
  isActive: boolean;
  /** 0 for the company, 1 for its children, and so on. */
  depth: number;
}

const ORG_ADMIN = "base.org_admin";
const SECURITY_ADMIN = "base.security_admin";

async function asOrg<T>(actor: Ctx, mode: "read" | "write", fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTenant(actor.tenantId, async (tx) => {
    const keys = (await effectiveGroups(tx, actor.userId)).map((g) => g.key);
    // People who assign roles need to see the tree; only outlet admins may change it.
    const allowed = mode === "write" ? keys.includes(ORG_ADMIN) : keys.includes(ORG_ADMIN) || keys.includes(SECURITY_ADMIN);
    if (!allowed) throw new ForbiddenError(ORG_ADMIN, "use");
    if (mode === "write") await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`org:${actor.tenantId}`]);
    return fn(tx);
  });
}

/** The whole tree in display order (parents before children, siblings by name). */
export async function listOutletsTx(tx: Tx): Promise<OutletRow[]> {
  const { rows } = await tx.query(
    `WITH RECURSIVE t AS (
       SELECT o.*, 0 AS depth, ARRAY[lower(o.name), o.id::text] AS path FROM outlet o WHERE o.parent_id IS NULL
       UNION ALL
       SELECT o.*, t.depth + 1, t.path || ARRAY[lower(o.name), o.id::text] FROM outlet o JOIN t ON o.parent_id = t.id
     )
     SELECT id, parent_id, kind, name, code, is_active, depth FROM t ORDER BY path`,
  );
  return rows.map((r) => ({ id: r.id, parentId: r.parent_id, kind: r.kind, name: r.name, code: r.code, isActive: r.is_active, depth: r.depth }));
}

export function listOutlets(actor: Ctx): Promise<OutletRow[]> {
  return asOrg(actor, "read", listOutletsTx);
}

export async function rootOutletId(tx: Tx): Promise<string> {
  const r = await tx.query("SELECT id FROM outlet WHERE parent_id IS NULL");
  return r.rows[0].id as string;
}

async function audit(tx: Tx, actor: Ctx, action: string, id: string, detail: object): Promise<void> {
  await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,'outlet',$4,$5)", [
    actor.tenantId,
    actor.userId,
    action,
    id,
    JSON.stringify(detail),
  ]);
}

const cleanCode = (code: string | undefined | null) => (code?.trim() ? code.trim().toUpperCase() : null);

export async function createOutlet(actor: Ctx, input: { parentId: string; kind: "region" | "outlet"; name: string; code?: string }): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new OrgError("Enter a name.");
  if (input.kind !== "region" && input.kind !== "outlet") throw new OrgError("Choose region or outlet.");
  const code = cleanCode(input.code);
  return asOrg(actor, "write", async (tx) => {
    const parent = await tx.query("SELECT kind, is_active FROM outlet WHERE id = $1", [input.parentId]);
    if (!parent.rowCount) throw new OrgError("The parent no longer exists.");
    if (parent.rows[0].kind === "outlet") throw new OrgError("An outlet can't contain other places. Pick a region or the company.");
    if (!parent.rows[0].is_active) throw new OrgError("The parent is switched off.");
    if (code && (await tx.query("SELECT 1 FROM outlet WHERE code = $1", [code])).rowCount) throw new OrgError(`The code ${code} is already used.`);
    const r = await tx.query("INSERT INTO outlet (tenant_id, parent_id, kind, name, code) VALUES ($1,$2,$3,$4,$5) RETURNING id", [
      actor.tenantId,
      input.parentId,
      input.kind,
      name,
      code,
    ]);
    await audit(tx, actor, "outlet.create", r.rows[0].id, { name, kind: input.kind, parentId: input.parentId });
    return r.rows[0].id as string;
  });
}

export async function updateOutlet(actor: Ctx, id: string, patch: { name?: string; code?: string | null; isActive?: boolean }): Promise<void> {
  const name = patch.name?.trim();
  if (patch.name !== undefined && !name) throw new OrgError("Enter a name.");
  return asOrg(actor, "write", async (tx) => {
    const cur = await tx.query("SELECT parent_id, is_active FROM outlet WHERE id = $1", [id]);
    if (!cur.rowCount) throw new OrgError("That place no longer exists.");
    if (patch.code !== undefined) {
      const code = cleanCode(patch.code);
      if (code && (await tx.query("SELECT 1 FROM outlet WHERE code = $1 AND id <> $2", [code, id])).rowCount) throw new OrgError(`The code ${code} is already used.`);
      await tx.query("UPDATE outlet SET code = $2 WHERE id = $1", [id, code]);
    }
    if (name) await tx.query("UPDATE outlet SET name = $2 WHERE id = $1", [id, name]);
    if (patch.isActive !== undefined && patch.isActive !== cur.rows[0].is_active) {
      if (cur.rows[0].parent_id === null) throw new OrgError("The company itself can't be switched off.");
      if (!patch.isActive && (await tx.query("SELECT 1 FROM outlet WHERE parent_id = $1 AND is_active", [id])).rowCount) {
        throw new OrgError("Switch off the places inside it first.");
      }
      if (patch.isActive && !(await tx.query("SELECT 1 FROM outlet WHERE id = $1 AND is_active", [cur.rows[0].parent_id])).rowCount) {
        throw new OrgError("Switch on the parent first.");
      }
      await tx.query("UPDATE outlet SET is_active = $2 WHERE id = $1", [id, patch.isActive]);
    }
    await audit(tx, actor, "outlet.update", id, patch);
  });
}

/**
 * Outlets where this person may perform `action` on `entity` (for "which outlet is this order for?" pickers).
 * Needs no admin rights: it only returns places the person already has the permission for.
 */
export function outletChoices(ctx: Ctx, cat: Catalogue, entity: string, action: string): Promise<{ id: string; name: string; depth: number }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const allowed = new Set(await outletIdsFor(tx, ctx.userId, await grantingGroups(tx, ctx, cat, entity, action)));
    return (await listOutletsTx(tx)).filter((o) => o.isActive && o.kind !== "region" && allowed.has(o.id)).map((o) => ({ id: o.id, name: o.name, depth: o.depth }));
  });
}
