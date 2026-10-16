import { catalogue } from "@modules/index";
import { withTenant } from "../db/tx";
import type { Tx } from "../db/pool";
import { assertCan, can, scopedWhere, type Ctx } from "../security/authorize";
import { fieldAccessTx } from "../security/fields";
import { ApiError, snake, type ApiField, type ApiResource } from "./resource";

export type Op = "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "nin" | "like" | "null" | "between";
const OPS: Record<string, Op> = { eq: "eq", "=": "eq", ne: "ne", "!=": "ne", gt: "gt", ">": "gt", gte: "gte", ">=": "gte", lt: "lt", "<": "lt", lte: "lte", "<=": "lte", in: "in", nin: "nin", "not in": "nin", like: "like", null: "null", is: "null", between: "between" };
const SQLOP: Record<string, string> = { eq: "=", ne: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Filter { field: string; op: Op; value: unknown }
export interface ListQuery {
  q?: string;
  filters: Filter[];
  sort?: string;
  fields?: string[];
  expand?: string[];
  page: number;
  pageSize: number;
  includeArchived?: boolean;
}

const exprOf = (f: ApiField, name: string): string => f.expr ?? `r."${f.column ?? snake(name)}"`;

/** What a column becomes in JSON: dates and times as ISO text, everything else as the driver gives it (numerics are strings). */
function selectExpr(f: ApiField, name: string): string {
  const e = exprOf(f, name);
  if (f.type === "date") return `${e}::text`;
  if (f.type === "datetime") return `to_char(${e} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  return e;
}

function castValue(res: ApiResource, name: string, f: ApiField, v: unknown): unknown {
  const bad = (m: string) => new ApiError(400, "bad_request", `${name}: ${m}`, name);
  if (v === null) return null;
  const s = String(v);
  switch (f.type) {
    case "integer": if (!/^-?\d{1,15}$/.test(s)) throw bad("expected a whole number"); return s;
    case "decimal": case "money": if (!/^-?\d{1,18}(\.\d{1,6})?$/.test(s)) throw bad("expected a decimal number like 12.50"); return s;
    case "boolean": if (!["true", "false", "1", "0"].includes(s)) throw bad("expected true or false"); return s === "true" || s === "1";
    case "date": if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw bad("expected a date like 2026-10-16"); return s;
    case "datetime": if (Number.isNaN(Date.parse(s))) throw bad("expected an ISO date and time"); return s;
    case "enum": if (!f.enum?.includes(s)) throw bad(`expected one of ${f.enum?.join(", ")}`); return s;
    case "ref": if (!UUID.test(s)) throw bad("expected an id"); return s;
    default: return s;
  }
}

/** Compile validated filters to SQL. Field names are looked up in the declaration; values always travel as parameters. */
function compileFilters(res: ApiResource, filters: Filter[], params: unknown[]): string[] {
  const out: string[] = [];
  for (const flt of filters) {
    const f = res.fields[flt.field];
    if (!f || f.filterable === false) throw new ApiError(400, "bad_request", `Cannot filter by "${flt.field}".`, flt.field);
    const e = exprOf(f, flt.field);
    const cast = f.type === "integer" || f.type === "decimal" || f.type === "money" ? "::numeric" : f.type === "date" ? "::date" : f.type === "datetime" ? "::timestamptz" : f.type === "ref" ? "::uuid" : f.type === "boolean" ? "::boolean" : "";
    const sqlE = f.type === "datetime" || f.type === "date" ? e : e;
    const p = (v: unknown) => `$${params.push(castValue(res, flt.field, f, v))}${cast}`;
    switch (flt.op) {
      case "eq": case "ne": case "gt": case "gte": case "lt": case "lte":
        if (flt.value === null) { out.push(`${sqlE} IS ${flt.op === "ne" ? "NOT " : ""}NULL`); break; }
        out.push(`${sqlE} ${SQLOP[flt.op]} ${p(flt.value)}`); break;
      case "in": case "nin": {
        const list = Array.isArray(flt.value) ? flt.value : String(flt.value).split(",");
        if (!list.length || list.length > 200) throw new ApiError(400, "bad_request", `${flt.field}: give between 1 and 200 values`, flt.field);
        out.push(`${flt.op === "nin" ? "NOT " : ""}${sqlE}${f.type === "text" || f.type === "enum" ? "::text" : ""} IN (${list.map((v) => p(v)).join(", ")})`); break;
      }
      case "like": {
        if (f.type !== "text" && f.type !== "enum") throw new ApiError(400, "bad_request", `${flt.field}: like works on text fields`, flt.field);
        out.push(`${sqlE}::text ILIKE $${params.push(String(flt.value))}`); break;
      }
      case "null": out.push(`${sqlE} IS ${String(flt.value) === "false" ? "NOT " : ""}NULL`); break;
      case "between": {
        const [a, b] = Array.isArray(flt.value) ? flt.value : String(flt.value).split(",");
        if (a === undefined || b === undefined) throw new ApiError(400, "bad_request", `${flt.field}: between needs two values`, flt.field);
        out.push(`${sqlE} BETWEEN ${p(a)} AND ${p(b)}`); break;
      }
    }
  }
  return out;
}

export function parseOp(raw: string): Op {
  const op = OPS[raw];
  if (!op) throw new ApiError(400, "bad_request", `Unknown filter operator "${raw}".`);
  return op;
}

function sortSql(res: ApiResource, sort: string | undefined): string {
  const parts = (sort || res.defaultSort).split(",").filter(Boolean).slice(0, 4);
  const out = parts.map((p) => {
    const desc = p.startsWith("-");
    const name = desc ? p.slice(1) : p;
    const f = res.fields[name];
    if (!f || f.sortable === false) throw new ApiError(400, "bad_request", `Cannot sort by "${name}".`, name);
    return `${exprOf(f, name)} ${desc ? "DESC" : "ASC"} NULLS LAST`;
  });
  return `${out.join(", ")}, r."id"`;
}

async function scopedSource(tx: Tx, ctx: Ctx, res: ApiResource, startIndex = 1) {
  await assertCan(tx, ctx, catalogue, res.entity, "read");
  const scope = await scopedWhere(tx, ctx, catalogue, res.entity, "read", startIndex);
  return { from: `(SELECT * FROM "${res.table}" WHERE ${scope.sql}) r ${res.joins ?? ""}`, params: scope.params };
}

function pickFields(res: ApiResource, wanted: string[] | undefined): string[] {
  const all = Object.keys(res.fields);
  if (!wanted?.length) return all;
  for (const w of wanted) if (!res.fields[w] && w !== "id") throw new ApiError(400, "bad_request", `Unknown field "${w}".`, w);
  return wanted.filter((w) => w !== "id");
}

function shape(res: ApiResource, row: Record<string, unknown>, names: string[], hidden: Set<string>): Record<string, unknown> {
  const out: Record<string, unknown> = { id: row.id, type: res.singular };
  for (const n of names) {
    const f = res.fields[n]!;
    if (f.column && hidden.has(f.column)) continue;
    if (!f.column && hidden.has(snake(n))) continue;
    out[n] = row[n];
  }
  if (res.versionField && row.__version) out.version = row.__version;
  return out;
}

function selectList(res: ApiResource, names: string[]): string {
  const cols = names.map((n) => `${selectExpr(res.fields[n]!, n)} AS "${n}"`);
  cols.push(`r."id" AS "id"`);
  if (res.versionField) cols.push(`(extract(epoch from r."${res.versionField}") * 1000)::bigint::text AS "__version"`);
  return cols.join(", ");
}

export async function listRecords(ctx: Ctx, res: ApiResource, q: ListQuery): Promise<{ rows: Record<string, unknown>[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const src = await scopedSource(tx, ctx, res);
    const params = [...src.params];
    const where: string[] = ["TRUE"];
    if (res.activeField && !q.includeArchived) where.push(`r."${res.activeField}"`);
    if (q.q?.trim() && res.search?.length) {
      const p = `$${params.push(`%${q.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      where.push(`(${res.search.map((s) => `${s}::text ILIKE ${p}`).join(" OR ")})`);
    }
    where.push(...compileFilters(res, q.filters, params));
    const names = pickFields(res, q.fields);
    const order = sortSql(res, q.sort);
    const size = Math.min(Math.max(q.pageSize, 1), 200);
    const offset = (Math.max(q.page, 1) - 1) * size;
    const [rows, total, access] = await Promise.all([
      tx.query(`SELECT ${selectList(res, names)} FROM ${src.from} WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT ${size} OFFSET ${offset}`, params),
      tx.query(`SELECT count(*)::int AS n FROM ${src.from} WHERE ${where.join(" AND ")}`, params),
      fieldAccessTx(tx, ctx, res.entity),
    ]);
    const hidden = new Set(access.hidden);
    const shaped = rows.rows.map((r) => shape(res, r, names, hidden));
    await expandRefs(tx, ctx, res, shaped, q.expand ?? []);
    return { rows: shaped, total: total.rows[0].n };
  });
}

export async function getRecord(ctx: Ctx, res: ApiResource, id: string, opts: { fields?: string[]; expand?: string[] } = {}): Promise<Record<string, unknown>> {
  if (!UUID.test(id)) throw new ApiError(404, "not_found", "No such record.");
  return withTenant(ctx.tenantId, async (tx) => {
    const src = await scopedSource(tx, ctx, res, 2);
    const names = pickFields(res, opts.fields);
    const r = await tx.query(`SELECT ${selectList(res, names)} FROM ${src.from} WHERE r."id" = $1`, [id, ...src.params]);
    if (!r.rowCount) throw new ApiError(404, "not_found", "No such record.");
    const access = await fieldAccessTx(tx, ctx, res.entity);
    const rec = shape(res, r.rows[0], names, new Set(access.hidden));
    await expandRefs(tx, ctx, res, [rec], opts.expand ?? []);
    return rec;
  });
}

export async function getWithDetail(ctx: Ctx, res: ApiResource, id: string, opts: { fields?: string[]; expand?: string[] } = {}): Promise<Record<string, unknown>> {
  const rec = await getRecord(ctx, res, id, opts);
  return res.detail ? { ...rec, ...(await res.detail(ctx, id)) } : rec;
}

export async function countRecords(ctx: Ctx, res: ApiResource, filters: Filter[], q?: string): Promise<number> {
  return withTenant(ctx.tenantId, async (tx) => {
    const src = await scopedSource(tx, ctx, res);
    const params = [...src.params];
    const where = ["TRUE", ...(res.activeField ? [`r."${res.activeField}"`] : []), ...compileFilters(res, filters, params)];
    if (q?.trim() && res.search?.length) {
      const p = `$${params.push(`%${q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      where.push(`(${res.search.map((s) => `${s}::text ILIKE ${p}`).join(" OR ")})`);
    }
    return (await tx.query(`SELECT count(*)::int AS n FROM ${src.from} WHERE ${where.join(" AND ")}`, params)).rows[0].n;
  });
}

const PART = /^(day|week|month|quarter|year)\(([A-Za-z0-9]+)\)$/;
const MEASURE = /^(sum|avg|min|max|count)(?:\(([A-Za-z0-9]+)\))?$/;
/** Totals grouped by fields (or by a date part such as month(orderDate)). Sums are done in the database as numerics. */
export async function aggregate(ctx: Ctx, res: ApiResource, a: { groupBy: string[]; measures: string[]; filters: Filter[] }): Promise<Record<string, unknown>[]> {
  if (!a.measures.length) a = { ...a, measures: ["count"] };
  if (a.groupBy.length > 3 || a.measures.length > 5) throw new ApiError(400, "bad_request", "At most 3 group-by fields and 5 measures.");
  const groups: { sql: string; alias: string }[] = a.groupBy.map((g) => {
    const m = PART.exec(g);
    if (m) {
      const f = res.fields[m[2]!];
      if (!f || (f.type !== "date" && f.type !== "datetime")) throw new ApiError(400, "bad_request", `${g}: not a date field`);
      const fmt = { day: "YYYY-MM-DD", week: 'IYYY-"W"IW', month: "YYYY-MM", quarter: 'YYYY-"Q"Q', year: "YYYY" }[m[1]!];
      return { sql: `to_char(${exprOf(f, m[2]!)}, '${fmt}')`, alias: m[1] + "_" + m[2] };
    }
    const f = res.fields[g];
    if (!f || f.type === "json" || f.filterable === false) throw new ApiError(400, "bad_request", `Cannot group by "${g}".`, g);
    return { sql: exprOf(f, g), alias: g };
  });
  const meas = a.measures.map((m) => {
    const p = MEASURE.exec(m);
    if (!p) throw new ApiError(400, "bad_request", `Unknown measure "${m}".`);
    if (p[1] === "count") return { sql: "count(*)::int", alias: "count" };
    const f = res.fields[p[2] ?? ""];
    if (!f || !["integer", "decimal", "money"].includes(f.type)) throw new ApiError(400, "bad_request", `${m}: needs a number field`);
    return { sql: `${p[1]}(${exprOf(f, p[2]!)})::numeric(24,4)::text`, alias: `${p[1]}_${p[2]}` };
  });
  return withTenant(ctx.tenantId, async (tx) => {
    const src = await scopedSource(tx, ctx, res);
    const params = [...src.params];
    const where = ["TRUE", ...(res.activeField ? [`r."${res.activeField}"`] : []), ...compileFilters(res, a.filters, params)];
    const sel = [...groups.map((g) => `${g.sql} AS "${g.alias}"`), ...meas.map((m) => `${m.sql} AS "${m.alias}"`)];
    const sql = `SELECT ${sel.join(", ")} FROM ${src.from} WHERE ${where.join(" AND ")}${groups.length ? ` GROUP BY ${groups.map((_, i) => i + 1).join(", ")} ORDER BY ${groups.map((_, i) => i + 1).join(", ")}` : ""} LIMIT 1000`;
    return (await tx.query(sql, params)).rows;
  });
}

/** `expand=customer` adds a small `customer: {id, name}` next to `customerId`, for the records the person may read. */
async function expandRefs(tx: Tx, ctx: Ctx, res: ApiResource, rows: Record<string, unknown>[], expand: string[]): Promise<void> {
  const { findResource } = await import("./registry");
  for (const name of expand.slice(0, 3)) {
    const field = res.fields[`${name}Id`] ?? res.fields[name];
    const key = res.fields[`${name}Id`] ? `${name}Id` : name;
    if (!field || field.type !== "ref" || !field.ref) throw new ApiError(400, "bad_request", `Cannot expand "${name}".`);
    const target = findResource(field.ref);
    if (!target) continue;
    const ids = [...new Set(rows.map((r) => r[key]).filter((v): v is string => typeof v === "string"))];
    if (!ids.length) continue;
    if (!(await can(tx, ctx, catalogue, target.entity, "read"))) continue;
    const src = await scopedSource(tx, ctx, target, 2);
    const labelField = target.fields[target.label ?? "name"];
    const label = labelField ? exprOf(labelField, target.label ?? "name") : `r."id"::text`;
    const found = await tx.query(`SELECT r."id" AS id, ${label} AS label FROM ${src.from} WHERE r."id" = ANY($1::uuid[])`, [ids, ...src.params]);
    const byId = new Map(found.rows.map((x) => [x.id as string, x.label as string]));
    for (const r of rows) {
      const id = r[key];
      if (typeof id === "string" && byId.has(id)) r[name] = { id, [target.label ?? "name"]: byId.get(id) };
    }
  }
}

/** Keys the caller may send on create or change: the declared, writable fields (plus `lines` and similar nested names a resource lists). */
export function checkWritable(res: ApiResource, body: Record<string, unknown>, extra: string[] = []): void {
  for (const k of Object.keys(body)) {
    const f = res.fields[k];
    if (f?.readOnly || f?.expr) throw new ApiError(400, "bad_request", `"${k}" is read-only.`, k);
    if (!f && !extra.includes(k)) throw new ApiError(400, "bad_request", `Unknown field "${k}".`, k);
  }
}

export async function currentVersion(ctx: Ctx, res: ApiResource, id: string): Promise<string | null> {
  if (!res.versionField) return null;
  const r = await getRecord(ctx, res, id);
  return (r.version as string) ?? null;
}

export async function currentStatus(ctx: Ctx, res: ApiResource, id: string): Promise<string | null> {
  if (!res.statusField) return null;
  const r = await getRecord(ctx, res, id, { fields: [res.statusField] });
  return (r[res.statusField] as string) ?? null;
}
