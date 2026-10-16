import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const CENTER = "manufacturing.work_center";
const WORK = "manufacturing.work_order";
const BOM = "manufacturing.bom";

export interface WorkCenter { id: string; name: string; code: string | null; cost_per_hour: string; is_active: boolean }
export interface Operation { id: string; seq: number; name: string; work_center_id: string; work_center_name: string; minutes: string }
export interface WorkOrder {
  id: string; order_id: string; order_number: string; product_name: string; seq: number; name: string; work_center_id: string; work_center_name: string;
  planned_minutes: string; actual_minutes: string; state: "pending" | "in_progress" | "done"; started_at: string | null; finished_at: string | null; order_state: string;
}

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That name is already used.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by a bill of materials or an order.");
  throw err;
};

// ---------------------------------------------------------------- work centres

export const listWorkCenters = (ctx: Ctx, includeInactive = false) =>
  withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, CENTER, "read");
    return (await tx.query("SELECT id, name, code, cost_per_hour::text, is_active FROM mrp_work_center WHERE ($1::boolean OR is_active) ORDER BY name", [includeInactive])).rows as WorkCenter[];
  });

const centerInput = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Enter a name.").max(80),
  code: z.string().trim().max(20).optional().transform((v) => v || null),
  costPerHour: z.string().trim().regex(/^\d+(\.\d{1,4})?$/, "Enter the cost of an hour as a number.").optional(),
  isActive: z.boolean().optional(),
});
export async function saveWorkCenter(ctx: Ctx, raw: z.input<typeof centerInput>): Promise<WorkCenter> {
  const d = check(centerInput, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => {
    const v = { name: d.name, code: d.code ?? null, cost_per_hour: d.costPerHour ?? "0", ...(d.isActive !== undefined ? { is_active: d.isActive } : {}) };
    return d.id ? updateRow<WorkCenter>(tx, ctx, catalogue, CENTER, d.id, v) : insertRow<WorkCenter>(tx, ctx, catalogue, CENTER, v);
  }).catch(friendly);
}
export const deleteWorkCenter = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, CENTER, id)).catch(friendly);

// ---------------------------------------------------------------- operations of a bill of materials

export async function listOperations(ctx: Ctx, bomId: string): Promise<Operation[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, BOM, bomId);
    return (await tx.query("SELECT o.id, o.seq, o.name, o.work_center_id, w.name AS work_center_name, o.minutes::text FROM mrp_operation o JOIN mrp_work_center w ON w.id = o.work_center_id WHERE o.bom_id = $1 ORDER BY o.seq", [bomId])).rows as Operation[];
  });
}

const opsInput = z.array(z.object({ name: z.string().trim().min(1, "Name every operation.").max(80), workCenterId: uuid("Choose a work centre for every operation."), minutes: z.string().trim().regex(/^\d+(\.\d{1,2})?$/, "Enter minutes as a number.").refine((v) => Number(v) > 0, "Minutes must be more than zero.") })).max(30);

/** Replace the operations of a bill, in the order given. Orders already confirmed keep the work orders they were given. */
export async function saveOperations(ctx: Ctx, bomId: string, raw: z.input<typeof opsInput>): Promise<Operation[]> {
  const ops = check(opsInput, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOM, "write");
    await getRow(tx, ctx, catalogue, BOM, bomId);
    await tx.query("DELETE FROM mrp_operation WHERE bom_id = $1", [bomId]);
    for (const [i, o] of ops.entries()) {
      await tx.query("INSERT INTO mrp_operation (tenant_id, bom_id, seq, name, work_center_id, minutes) VALUES ($1,$2,$3,$4,$5,$6)", [ctx.tenantId, bomId, i + 1, o.name, o.workCenterId, o.minutes]);
    }
  }).catch(friendly);
  return listOperations(ctx, bomId);
}

// ---------------------------------------------------------------- work orders

/** Called when an order is confirmed: one work order per operation, with the time scaled to the quantity ordered. */
export async function createWorkOrdersTx(tx: Tx, ctx: Ctx, order: { id: string; bom_id: string; qty: string }): Promise<number> {
  await tx.query("DELETE FROM mrp_work_order WHERE order_id = $1", [order.id]);
  const { rows } = await tx.query(
    `INSERT INTO mrp_work_order (tenant_id, order_id, seq, name, work_center_id, planned_minutes, cost_per_hour)
     SELECT $1, $2, o.seq, o.name, o.work_center_id, greatest(round(o.minutes * $3::numeric / b.qty_produced, 2), 0.01), w.cost_per_hour
       FROM mrp_operation o JOIN mrp_bom b ON b.id = o.bom_id JOIN mrp_work_center w ON w.id = o.work_center_id WHERE o.bom_id = $4 ORDER BY o.seq RETURNING id`,
    [ctx.tenantId, order.id, order.qty, order.bom_id],
  );
  return rows.length;
}

/** Orders cannot be made until every work order of theirs is done. */
export async function assertWorkOrdersDoneTx(tx: Tx, orderId: string): Promise<void> {
  const r = await tx.query("SELECT count(*)::int AS n FROM mrp_work_order WHERE order_id = $1 AND state <> 'done'", [orderId]);
  if (r.rows[0].n > 0) throw new UserError(`Finish the ${r.rows[0].n} open work order${r.rows[0].n === 1 ? "" : "s"} first.`);
}

export interface WorkOrderFilter { orderId?: string; centerId?: string; states?: WorkOrder["state"][] }

export async function listWorkOrders(ctx: Ctx, f: WorkOrderFilter = {}): Promise<WorkOrder[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, WORK, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, WORK, "read");
    const params: unknown[] = [...scope.params];
    const w: string[] = ["TRUE"];
    if (f.orderId) w.push(`k.order_id = $${params.push(f.orderId)}`);
    if (f.centerId) w.push(`k.work_center_id = $${params.push(f.centerId)}`);
    if (f.states?.length) w.push(`k.state = ANY($${params.push(f.states)}::text[])`);
    const { rows } = await tx.query(
      `SELECT k.id, k.order_id, o.number AS order_number, p.name AS product_name, k.seq, k.name, k.work_center_id, w.name AS work_center_name,
              k.planned_minutes::text, k.actual_minutes::text, k.state, k.started_at::text, k.finished_at::text, o.state AS order_state
         FROM (SELECT * FROM mrp_work_order WHERE ${scope.sql}) k JOIN mrp_order o ON o.id = k.order_id JOIN product p ON p.id = o.product_id JOIN mrp_work_center w ON w.id = k.work_center_id
        WHERE ${w.join(" AND ")} ORDER BY o.created_at DESC, o.number, k.seq LIMIT 500`,
      params,
    );
    return rows as WorkOrder[];
  });
}

/** Start a step. Only confirmed orders can be worked on, and steps are taken in order. */
export async function startWorkOrder(ctx: Ctx, id: string): Promise<WorkOrder> {
  await withTenant(ctx.tenantId, async (tx) => {
    const k = await getRow<{ id: string; order_id: string; seq: number; state: string }>(tx, ctx, catalogue, WORK, id);
    if (k.state !== "pending") throw new UserError("This step was already started.");
    const o = await tx.query("SELECT state FROM mrp_order WHERE id = $1", [k.order_id]);
    if (o.rows[0]?.state !== "confirmed") throw new UserError("Only a confirmed order can be worked on.");
    const before = await tx.query("SELECT 1 FROM mrp_work_order WHERE order_id = $1 AND seq < $2 AND state <> 'done' LIMIT 1", [k.order_id, k.seq]);
    if (before.rowCount) throw new UserError("Finish the earlier steps first.");
    await updateRow(tx, ctx, catalogue, WORK, id, { state: "in_progress", started_at: new Date().toISOString() });
  });
  return one(ctx, id);
}

/** Finish a step. The minutes worked default to the time since it started. */
export async function finishWorkOrder(ctx: Ctx, id: string, minutes?: string): Promise<WorkOrder> {
  const m = minutes?.trim() ? check(z.string().regex(/^\d+(\.\d{1,2})?$/, "Enter minutes as a number."), minutes.trim(), UserError) : undefined;
  await withTenant(ctx.tenantId, async (tx) => {
    const k = await getRow<{ id: string; state: string; started_at: string }>(tx, ctx, catalogue, WORK, id);
    if (k.state !== "in_progress") throw new UserError("Start the step before finishing it.");
    const actual = m ?? (await tx.query("SELECT greatest(round(extract(epoch FROM (now() - $1::timestamptz)) / 60, 2), 0.01)::text AS m", [k.started_at])).rows[0].m;
    await updateRow(tx, ctx, catalogue, WORK, id, { state: "done", finished_at: new Date().toISOString(), actual_minutes: actual });
  });
  return one(ctx, id);
}

async function one(ctx: Ctx, id: string): Promise<WorkOrder> {
  const rows = await listWorkOrders(ctx, {});
  const r = rows.find((x) => x.id === id);
  if (!r) throw new UserError("That work order is not available.");
  return r;
}

/** What the operations of an order cost: actual minutes (planned when none were recorded) at each work centre's hourly cost. Needs the view_cost permission. */
export async function operationCost(ctx: Ctx, orderId: string): Promise<string | null> {
  return withTenant(ctx.tenantId, async (tx) => {
    if (!(await canActAt(tx, ctx, catalogue, "inventory.move", "view_cost", null))) return null;
    const r = await tx.query("SELECT COALESCE(sum(round(CASE WHEN actual_minutes > 0 THEN actual_minutes ELSE planned_minutes END / 60 * cost_per_hour, 2)), 0)::numeric(20,2)::text AS c FROM mrp_work_order WHERE order_id = $1", [orderId]);
    return r.rows[0].c as string;
  });
}

// ---------------------------------------------------------------- reports

export interface WorkCenterReportRow { key: string; label: string; steps: number; done: number; planned_minutes: string; actual_minutes: string; efficiency: string | null; cost: string | null }

/** Per work centre: steps, finished steps, planned against actual minutes, efficiency (planned over actual) and cost. `days` limits to steps started recently. */
export async function workCenterReport(ctx: Ctx, f: { days?: number } = {}): Promise<WorkCenterReportRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, WORK, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, WORK, "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `WHERE k.started_at > now() - make_interval(days => $${params.push(f.days)}::int)` : "";
    const showCost = await canActAt(tx, ctx, catalogue, "inventory.move", "view_cost", null);
    const { rows } = await tx.query(
      `SELECT w.id::text AS key, w.name AS label, count(*)::int AS steps, count(*) FILTER (WHERE k.state = 'done')::int AS done,
              COALESCE(sum(k.planned_minutes) FILTER (WHERE k.state = 'done'), 0)::numeric(12,2)::text AS planned_minutes,
              COALESCE(sum(k.actual_minutes) FILTER (WHERE k.state = 'done'), 0)::numeric(12,2)::text AS actual_minutes,
              round(100 * sum(k.planned_minutes) FILTER (WHERE k.state = 'done') / NULLIF(sum(k.actual_minutes) FILTER (WHERE k.state = 'done'), 0), 0)::text AS efficiency,
              COALESCE(sum(round(CASE WHEN k.actual_minutes > 0 THEN k.actual_minutes ELSE k.planned_minutes END / 60 * k.cost_per_hour, 2)) FILTER (WHERE k.state = 'done'), 0)::numeric(20,2)::text AS cost
         FROM (SELECT * FROM mrp_work_order WHERE ${scope.sql}) k JOIN mrp_work_center w ON w.id = k.work_center_id ${recent}
        GROUP BY w.id, w.name ORDER BY count(*) DESC, w.name`,
      params,
    );
    return rows.map((r) => (showCost ? r : { ...r, cost: null })) as WorkCenterReportRow[];
  });
}

export type ProductionBy = "product" | "month";
export interface ProductionReportRow { key: string; label: string; orders: number; qty: string; parts_cost: string | null }

/** Finished manufacturing orders by product or month: orders, quantity made and what the parts cost. `days` limits to recent ones. */
export async function productionReport(ctx: Ctx, f: { by: ProductionBy; days?: number }): Promise<ProductionReportRow[]> {
  const expr = f.by === "product" ? "p.name" : "to_char(o.done_at, 'YYYY-MM')";
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "manufacturing.order", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "manufacturing.order", "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `AND o.done_at > now() - make_interval(days => $${params.push(f.days)}::int)` : "";
    const showCost = await canActAt(tx, ctx, catalogue, "inventory.move", "view_cost", null);
    const { rows } = await tx.query(
      `SELECT ${expr} AS key, ${expr} AS label, count(*)::int AS orders, sum(o.qty)::text AS qty, COALESCE(sum(o.total_cost), 0)::numeric(20,2)::text AS parts_cost
         FROM (SELECT * FROM mrp_order WHERE ${scope.sql}) o JOIN product p ON p.id = o.product_id WHERE o.state = 'done' ${recent}
        GROUP BY 1 ORDER BY ${f.by === "month" ? "1 DESC" : "count(*) DESC, 1"}`,
      params,
    );
    return rows.map((r) => (showCost ? r : { ...r, parts_cost: null })) as ProductionReportRow[];
  });
}

// ---------------------------------------------------------------- by-products

export interface ByProduct { id: string; product_id: string; sku: string; product_name: string; qty: string; cost_share_pct: string }

export async function listByProducts(ctx: Ctx, bomId: string): Promise<ByProduct[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, BOM, bomId);
    return (await tx.query("SELECT b.id, b.product_id, p.sku, p.name AS product_name, b.qty::text, b.cost_share_pct::text FROM mrp_bom_byproduct b JOIN product p ON p.id = b.product_id WHERE b.bom_id = $1 ORDER BY p.name", [bomId])).rows as ByProduct[];
  });
}

const byInput = z.array(z.object({
  productId: uuid("Choose the by-product."),
  qty: z.string().trim().regex(/^\d+(\.\d{1,6})?$/, "Enter the quantity as a number.").refine((v) => Number(v) > 0, "The quantity must be more than zero."),
  costSharePct: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter the share of the cost as a percentage.").refine((v) => Number(v) <= 100, "A share can't be more than 100%.").optional(),
})).max(10);

/** Replace a bill's by-products. Each takes a percentage of the parts' cost; together they must leave something for the main product. Batch-tracked goods can't be by-products. */
export async function saveByProducts(ctx: Ctx, bomId: string, raw: z.input<typeof byInput>): Promise<ByProduct[]> {
  const rows = check(byInput, raw, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOM, "write");
    const bom = await getRow<{ product_id: string }>(tx, ctx, catalogue, BOM, bomId);
    const seen = new Set<string>();
    let share = 0;
    for (const r of rows) {
      if (seen.has(r.productId)) throw new UserError("A by-product can be listed only once.");
      seen.add(r.productId);
      if (r.productId === bom.product_id) throw new UserError("The main product can't also be its own by-product.");
      const p = (await tx.query("SELECT name, kind, tracking FROM product WHERE id = $1", [r.productId])).rows[0];
      if (!p) throw new UserError("That by-product doesn't exist.");
      if (p.kind !== "goods") throw new UserError(`${p.name} is a service, so it can't be a by-product.`);
      if (p.tracking !== "none") throw new UserError(`${p.name} is tracked by batch, so it can't be a by-product.`);
      share += Number(r.costSharePct ?? "0");
    }
    if (share >= 100) throw new UserError("The by-products' shares must leave part of the cost for the main product (under 100% in total).");
    await tx.query("DELETE FROM mrp_bom_byproduct WHERE bom_id = $1", [bomId]);
    for (const r of rows) await tx.query("INSERT INTO mrp_bom_byproduct (tenant_id, bom_id, product_id, qty, cost_share_pct) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, bomId, r.productId, r.qty, r.costSharePct ?? "0"]);
  });
  return listByProducts(ctx, bomId);
}

/** What the by-products of this order's bill yield for the quantity ordered, with each share of the cost. Used when the order is made. */
export async function byProductsForOrderTx(tx: Tx, order: { bom_id: string; qty: string }): Promise<{ product_id: string; qty: string; cost_share_pct: string }[]> {
  return (await tx.query("SELECT b.product_id, round(b.qty * $2::numeric / m.qty_produced, 6)::text AS qty, b.cost_share_pct::text FROM mrp_bom_byproduct b JOIN mrp_bom m ON m.id = b.bom_id WHERE b.bom_id = $1", [order.bom_id, order.qty])).rows as { product_id: string; qty: string; cost_share_pct: string }[];
}
