import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { raiseForFailedCheckTx } from "./alerts";

const POINT = "quality.point";
const CHECK = "quality.check";

export interface Point { id: string; name: string; product_id: string | null; category_id: string | null; kind: "pass_fail" | "measure"; norm_min: string | null; norm_max: string | null; unit: string | null; instructions: string | null; is_active: boolean }
export interface PointRow extends Point { product_name: string | null; category_name: string | null }
export interface QCheck { id: string; point_id: string; product_id: string; ref_type: string; ref_id: string; ref_label: string | null; state: "todo" | "pass" | "fail"; measured: string | null; note: string | null; accepted: boolean; checked_at: string | null; created_at: string }
export interface CheckRow extends QCheck { point_name: string; kind: Point["kind"]; norm_min: string | null; norm_max: string | null; unit: string | null; instructions: string | null; product_name: string; checker: string | null }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("A check point with that name already exists.");
  if (pgCode(err) === "23503") throw new UserError("That is used by quality checks. Switch it off instead.");
  throw err;
};

// ---------------------------------------------------------------- what to check

const num = z.union([z.string().trim().regex(/^-?\d{1,10}(\.\d{1,4})?$/, "Enter a number."), z.literal(""), z.null()]).transform((v) => v || null).optional();
const pointInput = z.object({
  name: z.string().trim().min(1, "Name the check.").max(120),
  productId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  categoryId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  kind: z.enum(["pass_fail", "measure"]).optional(),
  normMin: num, normMax: num,
  unit: z.string().trim().max(20).optional().transform((v) => v || null),
  instructions: z.string().trim().max(2000).optional().transform((v) => v || null),
  isActive: z.boolean().optional(),
});
export type PointInput = z.input<typeof pointInput>;

export async function listPoints(ctx: Ctx, includeInactive = false): Promise<PointRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, POINT, "read");
    return (await tx.query(
      `SELECT q.id, q.name, q.product_id, q.category_id, q.kind, q.norm_min::text, q.norm_max::text, q.unit, q.instructions, q.is_active, p.name AS product_name, c.name AS category_name
         FROM q_point q LEFT JOIN product p ON p.id = q.product_id LEFT JOIN product_category c ON c.id = q.category_id WHERE ($1::boolean OR q.is_active) ORDER BY q.name`,
      [includeInactive],
    )).rows as PointRow[];
  });
}

export async function savePoint(ctx: Ctx, raw: PointInput & { id?: string }): Promise<Point> {
  const d = check(pointInput, raw, UserError);
  if (d.productId && d.categoryId) throw new UserError("Choose a product or a category, not both.");
  const kind = d.kind ?? "pass_fail";
  if (kind === "measure" && d.normMin === null && d.normMax === null) throw new UserError("Give at least a lowest or highest allowed reading.");
  const vals = { name: d.name, product_id: d.productId ?? null, category_id: d.categoryId ?? null, kind, norm_min: d.normMin ?? null, norm_max: d.normMax ?? null, unit: d.unit, instructions: d.instructions, ...(d.isActive !== undefined ? { is_active: d.isActive } : {}) };
  return withTenant(ctx.tenantId, (tx) => (raw.id ? updateRow<Point>(tx, ctx, catalogue, POINT, raw.id, vals) : insertRow<Point>(tx, ctx, catalogue, POINT, vals))).catch((e) => {
    if (pgCode(e) === "23514") throw new UserError("The lowest reading can't be above the highest.");
    return friendly(e);
  });
}
export const deletePoint = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, POINT, id)).catch(friendly);

// ---------------------------------------------------------------- checks for documents

/**
 * Make the checks a document needs: one for every active point that matches one of its products (the product's, its category's, or any).
 * Called by other apps inside their own transaction, so a receipt and its checks appear together. Making them twice changes nothing.
 */
export async function createChecksTx(tx: Tx, ctx: Ctx, input: { refType: string; refId: string; refLabel?: string; productIds: string[] }): Promise<number> {
  const ids = [...new Set(input.productIds)];
  if (!ids.length) return 0;
  const r = await tx.query(
    `INSERT INTO q_check (tenant_id, point_id, product_id, ref_type, ref_id, ref_label)
     SELECT $1, q.id, p.id, $2, $3, $4 FROM q_point q JOIN product p ON p.id = ANY($5::uuid[])
      WHERE q.is_active AND (q.product_id = p.id OR (q.category_id IS NOT NULL AND q.category_id = p.category_id) OR (q.product_id IS NULL AND q.category_id IS NULL))
     ON CONFLICT (tenant_id, point_id, ref_type, ref_id, product_id) DO NOTHING`,
    [ctx.tenantId, input.refType, input.refId, input.refLabel ?? null, ids],
  );
  return r.rowCount ?? 0;
}

/** What still holds a document back: checks not done yet, and failed ones nobody has accepted. */
export async function blockingChecksTx(tx: Tx, refType: string, refId: string): Promise<{ todo: number; failed: number }> {
  const r = await tx.query("SELECT count(*) FILTER (WHERE state = 'todo')::int AS todo, count(*) FILTER (WHERE state = 'fail' AND NOT accepted)::int AS failed FROM q_check WHERE ref_type = $1 AND ref_id = $2", [refType, refId]);
  return { todo: r.rows[0].todo, failed: r.rows[0].failed };
}

export interface CheckFilter { states?: QCheck["state"][]; refType?: string; refId?: string; blocking?: boolean; page?: number; pageSize?: number }

export async function listChecks(ctx: Ctx, f: CheckFilter = {}): Promise<{ rows: CheckRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHECK, "read");
    const params: unknown[] = [];
    const w = ["TRUE"];
    if (f.states?.length) w.push(`c.state = ANY($${params.push(f.states)}::text[])`);
    if (f.refType) w.push(`c.ref_type = $${params.push(f.refType)}`);
    if (f.refId) w.push(`c.ref_id = $${params.push(f.refId)}`);
    if (f.blocking) w.push("(c.state = 'todo' OR (c.state = 'fail' AND NOT c.accepted))");
    const size = Math.min(f.pageSize ?? 50, 200);
    const src = "q_check c JOIN q_point q ON q.id = c.point_id JOIN product p ON p.id = c.product_id LEFT JOIN app_user u ON u.id = c.checked_by";
    const rows = await tx.query(
      `SELECT c.id, c.point_id, c.product_id, c.ref_type, c.ref_id, c.ref_label, c.state, c.measured::text, c.note, c.accepted, c.checked_at::text, c.created_at::text,
              q.name AS point_name, q.kind, q.norm_min::text, q.norm_max::text, q.unit, q.instructions, p.name AS product_name, u.name AS checker
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY (c.state = 'todo') DESC, c.created_at DESC LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params);
    return { rows: rows.rows as CheckRow[], total: total.rows[0].n };
  });
}

/**
 * Record a check. A measurement is judged against the point's limits; a pass/fail check takes the checker's answer. A failure needs a note saying what was wrong.
 * A finished check can be redone until the document it holds back has gone ahead (nothing here knows that, so redoing is always allowed to the inspector).
 */
export async function performCheck(ctx: Ctx, id: string, input: { result?: "pass" | "fail"; measured?: string; note?: string }): Promise<QCheck> {
  return withTenant(ctx.tenantId, async (tx) => {
    const c = await getRow<QCheck>(tx, ctx, catalogue, CHECK, id);
    const pt = (await tx.query("SELECT kind, norm_min, norm_max FROM q_point WHERE id = $1", [c.point_id])).rows[0] as { kind: string; norm_min: string | null; norm_max: string | null };
    let state: "pass" | "fail";
    let measured: string | null = null;
    if (pt.kind === "measure") {
      const m = (input.measured ?? "").trim();
      if (!/^-?\d{1,10}(\.\d{1,4})?$/.test(m)) throw new UserError("Enter the reading as a number.");
      measured = m;
      const ok = (await tx.query("SELECT ($2::numeric >= COALESCE($1::numeric, $2::numeric) AND $2::numeric <= COALESCE($3::numeric, $2::numeric)) AS ok", [pt.norm_min, m, pt.norm_max])).rows[0].ok as boolean;
      state = ok ? "pass" : "fail";
    } else {
      if (input.result !== "pass" && input.result !== "fail") throw new UserError("Choose pass or fail.");
      state = input.result;
    }
    const note = (input.note ?? "").trim();
    if (state === "fail" && !note) throw new UserError("Say what was wrong.");
    const row = await updateRow<QCheck>(tx, ctx, catalogue, CHECK, id, { state, measured, note: note || null, accepted: false, accepted_by: null, checked_by: ctx.userId, checked_at: new Date().toISOString() });
    if (state === "fail") await raiseForFailedCheckTx(tx, ctx, id);
    return row;
  });
}

/** A manager lets a failed check through: the goods are used anyway. The failure stays on record. */
export async function acceptFailed(ctx: Ctx, id: string, note: string): Promise<QCheck> {
  const why = note.trim();
  if (!why) throw new UserError("Say why the goods are accepted.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, CHECK, "accept", null);
    const c = await getRow<QCheck>(tx, ctx, catalogue, CHECK, id);
    if (c.state !== "fail") throw new UserError("Only a failed check needs accepting.");
    return updateRow<QCheck>(tx, ctx, catalogue, CHECK, id, { accepted: true, accepted_by: ctx.userId, note: `${c.note ?? ""}${c.note ? " — " : ""}Accepted: ${why}`.slice(0, 2000) });
  });
}

export async function qualityStats(ctx: Ctx): Promise<{ todo: number; failed: number; passedLast30: number; failedLast30: number; passRate: string | null }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CHECK, "read");
    const r = await tx.query(
      `SELECT count(*) FILTER (WHERE state = 'todo')::int AS todo, count(*) FILTER (WHERE state = 'fail' AND NOT accepted)::int AS failed,
              count(*) FILTER (WHERE state = 'pass' AND checked_at > now() - interval '30 days')::int AS p30, count(*) FILTER (WHERE state = 'fail' AND checked_at > now() - interval '30 days')::int AS f30,
              CASE WHEN count(*) FILTER (WHERE state <> 'todo' AND checked_at > now() - interval '30 days') > 0
                   THEN round(count(*) FILTER (WHERE state = 'pass' AND checked_at > now() - interval '30 days') * 100.0 / count(*) FILTER (WHERE state <> 'todo' AND checked_at > now() - interval '30 days'), 1)::text END AS rate
         FROM q_check`,
    );
    const x = r.rows[0];
    return { todo: x.todo, failed: x.failed, passedLast30: x.p30, failedLast30: x.f30, passRate: x.rate };
  });
}
