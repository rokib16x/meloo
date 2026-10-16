import { areaOf, readFeed } from "./events";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import "@modules/index";
import { catalogue } from "@modules/index";
import { resolveApiToken } from "./tokens";
import { withTenant } from "../db/tx";
import { UserError } from "../errors";
import { can, ForbiddenError } from "../security/authorize";
import { NotFoundError } from "../data/crud";
import { rateKey, rateLimit } from "../security/ratelimit";
import { aggregate, checkWritable, countRecords, currentStatus, currentVersion, getRecord, getWithDetail, listRecords, parseOp, type Filter, type ListQuery } from "./engine";
import { openApi } from "./openapi";
import { allResources, findResource } from "./registry";
import { ApiError, type ApiResource } from "./resource";

type Session = NonNullable<Awaited<ReturnType<typeof resolveApiToken>>>;
const H = { "Cache-Control": "private, no-store" };
const csv = (v: string | null): string[] | undefined => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : undefined);

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return NextResponse.json(body, { status, headers: { ...H, ...extra } });
}
function fail(e: ApiError, requestId: string, extra: Record<string, string> = {}): Response {
  return json({ error: { code: e.code, message: e.message, ...(e.field ? { field: e.field } : {}), ...(e.details ? { details: e.details } : {}), requestId } }, e.status, extra);
}

/** `filter[total][gte]=100`, `filter[status]=draft`, or `filters=[["status","in",["draft"]]]`. */
export function parseFilters(sp: URLSearchParams): Filter[] {
  const out: Filter[] = [];
  for (const [k, v] of sp.entries()) {
    const m = /^filter\[([A-Za-z0-9]+)\](?:\[([a-z]+)\])?$/.exec(k);
    if (m) out.push({ field: m[1]!, op: m[2] ? parseOp(m[2]) : "eq", value: v });
  }
  const raw = sp.get("filters");
  if (raw) {
    let list: unknown;
    try { list = JSON.parse(raw); } catch { throw new ApiError(400, "bad_request", "filters must be a JSON list."); }
    if (!Array.isArray(list) || list.length > 20) throw new ApiError(400, "bad_request", "filters must be a list of up to 20 conditions.");
    for (const c of list) {
      if (!Array.isArray(c) || c.length !== 3 || typeof c[0] !== "string") throw new ApiError(400, "bad_request", 'Each filter is ["field","operator",value].');
      out.push({ field: c[0], op: parseOp(String(c[1]).toLowerCase()), value: c[2] });
    }
  }
  return out;
}

function listQuery(sp: URLSearchParams): ListQuery {
  const num = (k: string, d: number) => { const n = Number(sp.get(k)); return Number.isFinite(n) && n > 0 ? Math.floor(n) : d; };
  return { q: sp.get("q") ?? undefined, filters: parseFilters(sp), sort: sp.get("sort") ?? undefined, fields: csv(sp.get("fields")), expand: csv(sp.get("expand")), page: Math.min(num("page", 1), 10_000), pageSize: Math.min(num("pageSize", 25), 200), includeArchived: sp.get("include") === "archived" };
}

async function body(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 1_000_000) throw new ApiError(413, "bad_request", "The request is too large.");
  try {
    const v = JSON.parse(text || "{}") as unknown;
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch { /* fall through */ }
  throw new ApiError(400, "bad_request", "Send a JSON object as the request body.");
}

/** Replay a stored answer for a retried write, or reserve the key so a concurrent duplicate waits. */
async function idempotent(s: Session, req: Request, raw: string, run: () => Promise<Response>): Promise<Response> {
  const key = req.headers.get("idempotency-key");
  if (!key || req.method === "GET") return run();
  if (key.length > 200) throw new ApiError(400, "bad_request", "Idempotency-Key is too long.");
  const hash = createHash("sha256").update(`${req.method} ${new URL(req.url).pathname}\n${raw}`).digest("hex");
  const got = await withTenant(s.tenantId, async (tx) => {
    await tx.query("DELETE FROM api_idempotency WHERE created_at < now() - interval '1 day' AND tenant_id = $1", [s.tenantId]);
    const ins = await tx.query("INSERT INTO api_idempotency (tenant_id, user_id, key, request_hash) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING key", [s.tenantId, s.userId, key, hash]);
    if (ins.rowCount) return null;
    return (await tx.query("SELECT request_hash, status, response FROM api_idempotency WHERE user_id = $1 AND key = $2", [s.userId, key])).rows[0] as { request_hash: string; status: number | null; response: unknown };
  });
  if (got) {
    if (got.request_hash !== hash) throw new ApiError(422, "idempotency_mismatch", "That Idempotency-Key was already used with a different request.");
    if (got.status === null) throw new ApiError(409, "duplicate", "A request with this Idempotency-Key is still running.");
    return json(got.response, got.status, { "Idempotent-Replay": "true" });
  }
  let res: Response;
  try { res = await run(); } catch (e) {
    await withTenant(s.tenantId, (tx) => tx.query("DELETE FROM api_idempotency WHERE user_id = $1 AND key = $2", [s.userId, key]));
    throw e;
  }
  if (res.status >= 500) await withTenant(s.tenantId, (tx) => tx.query("DELETE FROM api_idempotency WHERE user_id = $1 AND key = $2", [s.userId, key]));
  else await withTenant(s.tenantId, async (tx) => tx.query("UPDATE api_idempotency SET status = $3, response = $4 WHERE user_id = $1 AND key = $2", [s.userId, key, res.status, JSON.stringify(await res.clone().json())]));
  return res;
}

function checkIfMatch(req: Request, version: string | null): void {
  const m = req.headers.get("if-match");
  if (m && version !== null && m.replace(/"/g, "") !== version) throw new ApiError(412, "version_conflict", "The record changed since you read it. Fetch it again and retry.", undefined, { currentVersion: version });
}

async function visible(s: Session, r: ApiResource): Promise<boolean> {
  if (s.areas.length > 0 && !s.areas.includes(areaOf(r.entity))) return false;
  return withTenant(s.tenantId, (tx) => can(tx, s, catalogue, r.entity, "read"));
}

function describe(r: ApiResource) {
  return {
    name: r.name, singular: r.singular, title: r.title, path: `/api/v1/${r.name}`, sort: r.defaultSort, search: Boolean(r.search?.length), statusField: r.statusField ?? null,
    operations: { create: Boolean(r.create), update: Boolean(r.update), delete: Boolean(r.remove) },
    fields: Object.fromEntries(Object.entries(r.fields).map(([n, f]) => [n, { type: f.type, required: Boolean(f.required), readOnly: Boolean(f.readOnly || f.expr), ...(f.enum ? { enum: f.enum } : {}), ...(f.ref ? { ref: f.ref } : {}), filterable: f.filterable !== false, sortable: f.sortable !== false, ...(f.description ? { description: f.description } : {}) }])),
    actions: Object.fromEntries(Object.entries(r.actions ?? {}).map(([n, a]) => [n, { description: a.description, from: a.from ?? null, input: a.input ?? {} }])),
    events: r.events ?? [],
  };
}

/** The one entry point for /api/v1/*: authenticate, limit, route, and turn every failure into the standard error shape. */
export async function handle(req: Request, segments: string[]): Promise<Response> {
  const requestId = crypto.randomUUID();
  const s = await resolveApiToken(req.headers.get("authorization"));
  if (!s) return json({ error: { code: "unauthenticated", message: "Send a valid API token as 'Authorization: Bearer <token>'.", requestId } }, 401, { "WWW-Authenticate": "Bearer" });
  const limit = await rateLimit(rateKey("api", s.tenantId, s.userId), { limit: 600, windowSec: 60 });
  if (!limit.ok) return json({ error: { code: "rate_limited", message: "Too many requests.", requestId } }, 429, { "Retry-After": String(limit.retryAfterSec) });
  const write = req.method !== "GET" && req.method !== "HEAD";
  try {
    if (write && s.scope !== "write") throw new ApiError(403, "read_only_token", "This token is read-only. Make a token with write access.");
    const url = new URL(req.url);
    const [a, b, c, d] = segments;
    if (a === "openapi.json") {
      const mine: ApiResource[] = [];
      for (const r of allResources()) if (await visible(s, r)) mine.push(r);
      return json(openApi(mine, url.origin));
    }
    if (a === "events") {
      if (req.method !== "GET") throw new ApiError(405, "bad_request", "The events feed is read-only.");
      const after = url.searchParams.get("after");
      const n = after === "latest" ? "latest" : Number(after ?? 0);
      if (n !== "latest" && !(Number.isInteger(n) && n >= 0)) throw new ApiError(400, "bad_request", "after must be an event number or 'latest'.");
      const lim = url.searchParams.get("limit");
      return json(await readFeed(s, { after: n, limit: lim ? Number(lim) : undefined, type: url.searchParams.get("type") ?? undefined }));
    }
    if (a === "meta" && b === "resources") {
      if (!c) {
        const out = [];
        for (const r of allResources()) if (await visible(s, r)) out.push({ name: r.name, title: r.title, path: `/api/v1/${r.name}` });
        return json({ data: out });
      }
      const r = findResource(c);
      if (!r || !(await visible(s, r))) throw new ApiError(404, "not_found", "No such resource.");
      return json({ data: describe(r) });
    }
    const res = a ? findResource(a) : undefined;
    if (!res) throw new ApiError(404, "not_found", "No such resource. See /api/v1/meta/resources.");
    if (!(await visible(s, res))) throw new ApiError(404, "not_found", "No such resource.");
    const sp = url.searchParams;

    if (!b) {
      if (req.method === "GET") {
        const q = listQuery(sp);
        const { rows, total } = await listRecords(s, res, q);
        return json({ data: rows, page: q.page, pageSize: q.pageSize, total });
      }
      if (req.method === "POST") {
        if (!res.create) throw new ApiError(405, "bad_request", "This resource cannot be created over the API.");
        const raw = await req.clone().text();
        return await idempotent(s, req, raw, async () => {
          const data = await body(req);
          checkWritable(res, data, res.detail ? ["lines", "labels"] : []);
          const made = await res.create!(s, data);
          return json({ data: await getWithDetail(s, res, made.id) }, 201);
        });
      }
    } else if (b === "count" && req.method === "GET") {
      return json({ data: { count: await countRecords(s, res, parseFilters(sp), sp.get("q") ?? undefined) } });
    } else if (b === "aggregate" && req.method === "GET") {
      return json({ data: await aggregate(s, res, { groupBy: csv(sp.get("groupBy")) ?? [], measures: csv(sp.get("measures")) ?? [], filters: parseFilters(sp) }) });
    } else if (b === "batch" && req.method === "POST") {
      const raw = await req.clone().text();
      return await idempotent(s, req, raw, async () => {
        const data = await body(req);
        const ops = data.operations;
        if (!Array.isArray(ops) || ops.length === 0 || ops.length > 100) throw new ApiError(400, "bad_request", "Send 1 to 100 operations.");
        if (data.atomic) throw new ApiError(422, "validation", "Atomic batches are not supported yet; each operation is applied on its own.");
        const results = [];
        for (const op of ops as Record<string, unknown>[]) {
          try { results.push({ ok: true, data: await runOp(s, res, op) }); } catch (e) {
            const er = toApiError(e);
            results.push({ ok: false, error: { code: er.code, message: er.message, ...(er.field ? { field: er.field } : {}) } });
          }
        }
        return json({ data: results });
      });
    } else {
      const id = b;
      if (!c) {
        if (req.method === "GET") return json({ data: await getWithDetail(s, res, id, { fields: csv(sp.get("fields")), expand: csv(sp.get("expand")) }) }, 200, await etag(s, res, id));
        if (req.method === "PATCH") {
          if (!res.update) throw new ApiError(405, "bad_request", "This resource cannot be changed over the API.");
          const raw = await req.clone().text();
          return await idempotent(s, req, raw, async () => {
            checkIfMatch(req, await currentVersion(s, res, id));
            const data = await body(req);
            checkWritable(res, data, res.detail ? ["lines", "labels"] : []);
            await getRecord(s, res, id);
            await res.update!(s, id, data);
            return json({ data: await getWithDetail(s, res, id) }, 200, await etag(s, res, id));
          });
        }
        if (req.method === "DELETE") {
          if (!res.remove) throw new ApiError(405, "bad_request", "This resource cannot be deleted over the API.");
          await getRecord(s, res, id);
          await res.remove(s, id);
          return json({ data: { id, deleted: true } });
        }
      } else if (req.method === "POST" && res.actions?.[c]) {
        const act = res.actions[c]!;
        const raw = await req.clone().text();
        return await idempotent(s, req, raw, async () => {
          checkIfMatch(req, await currentVersion(s, res, id));
          const status = await currentStatus(s, res, id);
          if (act.from && status !== null && !act.from.includes(status)) throw new ApiError(409, "invalid_state", `Cannot ${c} from "${status}". Allowed from: ${act.from.join(", ")}.`, undefined, { status, allowedFrom: act.from });
          await act.run(s, id, await body(req));
          return json({ data: await getWithDetail(s, res, id) }, 200, await etag(s, res, id));
        });
      }
    }
    throw new ApiError(404, "not_found", "No such endpoint.");
  } catch (e) {
    const er = toApiError(e);
    if (er.status >= 500) console.error(requestId, e);
    return fail(er, requestId, er.status === 429 ? { "Retry-After": "1" } : {});
  }
}

async function etag(s: Session, res: ApiResource, id: string): Promise<Record<string, string>> {
  const v = await currentVersion(s, res, id).catch(() => null);
  return v ? { ETag: `"${v}"` } : {};
}

async function runOp(s: Session, res: ApiResource, op: Record<string, unknown>): Promise<unknown> {
  const kind = op.op;
  const data = (op.body && typeof op.body === "object" ? op.body : {}) as Record<string, unknown>;
  if (kind === "create") {
    if (!res.create) throw new ApiError(405, "bad_request", "This resource cannot be created over the API.");
    checkWritable(res, data, res.detail ? ["lines", "labels"] : []);
    return getWithDetail(s, res, (await res.create(s, data)).id);
  }
  const id = String(op.id ?? "");
  if (kind === "patch") {
    if (!res.update) throw new ApiError(405, "bad_request", "This resource cannot be changed over the API.");
    checkWritable(res, data, res.detail ? ["lines", "labels"] : []);
    await getRecord(s, res, id);
    await res.update(s, id, data);
    return getWithDetail(s, res, id);
  }
  if (kind === "action") {
    const act = res.actions?.[String(op.action)];
    if (!act) throw new ApiError(404, "not_found", `No such action "${String(op.action)}".`);
    const status = await currentStatus(s, res, id);
    if (act.from && status !== null && !act.from.includes(status)) throw new ApiError(409, "invalid_state", `Cannot ${String(op.action)} from "${status}".`);
    await act.run(s, id, data);
    return getWithDetail(s, res, id);
  }
  throw new ApiError(400, "bad_request", 'Each operation needs op: "create", "patch" or "action".');
}

export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e instanceof UserError) return new ApiError(422, "validation", e.message);
  if (e instanceof ForbiddenError) return new ApiError(403, "forbidden", "Your token's owner may not do this.");
  if (e instanceof NotFoundError) return new ApiError(404, "not_found", "No such record.");
  const code = (e as { code?: string })?.code;
  if (code === "23505") return new ApiError(409, "duplicate", "A record with the same unique value already exists.");
  if (code === "23503") return new ApiError(409, "locked", "Other records depend on this one.");
  if (code === "22P02" || code === "22007" || code === "22003") return new ApiError(400, "bad_request", "A value has the wrong format.");
  if (typeof (e as { message?: string })?.message === "string" && /locked|posted|cannot be changed|can't be changed|frozen/i.test((e as Error).message)) return new ApiError(409, "locked", (e as Error).message);
  return new ApiError(500, "internal", "Something went wrong. Nothing was changed.");
}
