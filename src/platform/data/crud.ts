import { runAutomations } from "../automation/service";
import type { Tx } from "../db/pool";
import type { Catalogue } from "../modules/catalogue";
import { assertCan, assertCanCreateAt, assertRowAccess, ForbiddenError, scopedWhere, type Ctx } from "../security/authorize";
import { guardWrite } from "../security/fields";

/**
 * Permission-checked record access for module code. Every function authorises the action, applies record rules
 * and outlet scoping, and writes the audit trail, so modules do not repeat that logic (or forget it).
 * Column names come from module code, never from users; they are still validated.
 */

const COLUMN = /^[a-z][a-z0-9_]*$/;
const RESERVED = new Set(["id", "tenant_id", "created_at"]);

export class NotFoundError extends Error {
  constructor(entity: string) {
    super(`${entity} not found`);
    this.name = "NotFoundError";
  }
}

function col(name: string): string {
  if (!COLUMN.test(name)) throw new Error(`Invalid column "${name}"`);
  return `"${name}"`;
}

function tableOf(cat: Catalogue, entity: string): string {
  const table = cat.entityTable(entity);
  if (!table) throw new Error(`Unknown entity "${entity}"`);
  return `"${table}"`;
}

const EVENT_NAME: Record<string, string> = { create: "created", update: "updated", delete: "deleted" };

async function audit(tx: Tx, ctx: Ctx, action: string, entity: string, id: string, detail: object = {}): Promise<void> {
  // The change feed (GET /api/v1/events) sees the same writes the audit trail does.
  if (EVENT_NAME[action]) {
    const fields = (detail as { fields?: string[] }).fields ?? null;
    await tx.query("INSERT INTO api_event (tenant_id, type, entity, record_id, actor_id, fields) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, `${entity}.${EVENT_NAME[action]}`, entity, id, ctx.userId, fields]);
  }
  await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5,$6)", [
    ctx.tenantId,
    ctx.userId,
    action,
    entity,
    id,
    JSON.stringify(detail),
  ]);
}

export interface ListOptions {
  /** Exact matches, ANDed. `null` matches NULL. */
  where?: Record<string, string | number | boolean | null>;
  /** Case-insensitive "contains" over these columns. */
  search?: { columns: string[]; q: string };
  orderBy?: string;
  desc?: boolean;
  limit?: number;
  offset?: number;
}

export async function listRows<T = Record<string, unknown>>(
  tx: Tx,
  ctx: Ctx,
  cat: Catalogue,
  entity: string,
  opts: ListOptions = {},
): Promise<{ rows: T[]; total: number }> {
  await assertCan(tx, ctx, cat, entity, "read");
  const scope = await scopedWhere(tx, ctx, cat, entity, "read");
  const params: unknown[] = [...scope.params];
  const clauses = [scope.sql];

  for (const [k, v] of Object.entries(opts.where ?? {})) {
    if (v === null) clauses.push(`${col(k)} IS NULL`);
    else clauses.push(`${col(k)} = $${params.push(v)}`);
  }
  const q = opts.search?.q.trim();
  if (q && opts.search?.columns.length) {
    const p = `$${params.push(`%${q.replace(/[\\%_]/g, "\\$&")}%`)}`;
    clauses.push(`(${opts.search.columns.map((c) => `${col(c)} ILIKE ${p}`).join(" OR ")})`);
  }
  const where = clauses.join(" AND ");
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500);
  const offset = Math.max(opts.offset ?? 0, 0);
  const order = `${col(opts.orderBy ?? "created_at")} ${opts.desc ? "DESC" : "ASC"}, "id"`;
  const table = tableOf(cat, entity);

  const [rows, total] = await Promise.all([
    tx.query(`SELECT * FROM ${table} WHERE ${where} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`, params),
    tx.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`, params),
  ]);
  return { rows: rows.rows as T[], total: total.rows[0].n };
}

export async function getRow<T = Record<string, unknown>>(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, id: string): Promise<T> {
  await assertCan(tx, ctx, cat, entity, "read");
  const scope = await scopedWhere(tx, ctx, cat, entity, "read", 2);
  const r = await tx.query(`SELECT * FROM ${tableOf(cat, entity)} WHERE id = $1 AND ${scope.sql}`, [id, ...scope.params]);
  if (!r.rowCount) throw new NotFoundError(entity);
  return r.rows[0] as T;
}

function entries(values: Record<string, unknown>): [string, unknown][] {
  const list = Object.entries(values).filter(([, v]) => v !== undefined);
  for (const [k] of list) if (RESERVED.has(k)) throw new Error(`Column "${k}" cannot be set directly`);
  return list;
}

export async function insertRow<T = Record<string, unknown>>(
  tx: Tx,
  ctx: Ctx,
  cat: Catalogue,
  entity: string,
  values: Record<string, unknown>,
  opts: { audit?: boolean } = {},
): Promise<T> {
  const outletColumn = cat.entityOutletColumn(entity);
  await assertCanCreateAt(tx, ctx, cat, entity, outletColumn ? ((values[outletColumn] as string | undefined) ?? null) : null);
  // Fields this person may not set take their default on a new record.
  values = await guardWrite(tx, ctx, entity, values, null, "ignore");
  const list = entries(values);
  const cols = ["tenant_id", ...list.map(([k]) => k)];
  const params = [ctx.tenantId, ...list.map(([, v]) => v)];
  const r = await tx.query(
    `INSERT INTO ${tableOf(cat, entity)} (${cols.map(col).join(", ")}) VALUES (${params.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    params,
  );
  if (opts.audit !== false) await audit(tx, ctx, "create", entity, r.rows[0].id);
  await runAutomations(tx, ctx, entity, "created", r.rows[0]);
  return r.rows[0] as T;
}

export async function updateRow<T = Record<string, unknown>>(
  tx: Tx,
  ctx: Ctx,
  cat: Catalogue,
  entity: string,
  id: string,
  values: Record<string, unknown>,
  opts: { locked?: "reject" | "ignore" } = {},
): Promise<T> {
  await assertRowAccess(tx, ctx, cat, entity, "write", id);
  // Field-level rules: a change to a field this person may not change is refused (or, for screens that show it read-only, dropped).
  values = await guardWrite(tx, ctx, entity, values, await getRow<Record<string, unknown>>(tx, ctx, cat, entity, id).catch(() => null), opts.locked ?? "reject");
  const outletColumn = cat.entityOutletColumn(entity);
  // Moving a row to another outlet needs the right to create there.
  if (outletColumn && values[outletColumn] !== undefined) await assertCanCreateAt(tx, ctx, cat, entity, values[outletColumn] as string | null);
  const list = entries(values);
  if (!list.length) return getRow<T>(tx, ctx, cat, entity, id);
  const sets = list.map(([k], i) => `${col(k)} = $${i + 2}`);
  if (await hasColumn(tx, cat, entity, "updated_at")) sets.push(`"updated_at" = now()`);
  const r = await tx.query(`UPDATE ${tableOf(cat, entity)} SET ${sets.join(", ")} WHERE id = $1 RETURNING *`, [id, ...list.map(([, v]) => v)]);
  await audit(tx, ctx, "update", entity, id, { fields: list.map(([k]) => k) });
  await runAutomations(tx, ctx, entity, "updated", r.rows[0], list.map(([k]) => k));
  return r.rows[0] as T;
}

export async function deleteRow(tx: Tx, ctx: Ctx, cat: Catalogue, entity: string, id: string): Promise<void> {
  await assertRowAccess(tx, ctx, cat, entity, "delete", id);
  await tx.query(`DELETE FROM ${tableOf(cat, entity)} WHERE id = $1`, [id]);
  await audit(tx, ctx, "delete", entity, id);
}

async function hasColumn(tx: Tx, cat: Catalogue, entity: string, column: string): Promise<boolean> {
  const r = await tx.query("SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2", [
    cat.entityTable(entity),
    column,
  ]);
  return r.rowCount === 1;
}

export { ForbiddenError };
