import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, isoDate, quantity, uuid } from "@/platform/data/validate";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { consumeStockTx, mapStockError, produceStockTx, reverseMoveTx, type Location } from "../inventory/service";
import type { Product } from "../catalog/service";
import { assertWorkOrdersDoneTx, byProductsForOrderTx, createWorkOrdersTx } from "./routing";

const BOM = "manufacturing.bom";
const ORDER = "manufacturing.order";

export interface Bom { id: string; number: string; name: string; product_id: string; qty_produced: string; note: string | null; is_active: boolean; created_by: string; created_at: string; updated_at: string }
export interface BomLine { id: string; product_id: string; sku: string; product_name: string; qty: string; unit_cost: string | null; line_cost: string | null }
export interface BomRow extends Bom { product_name: string; sku: string; lines: number; cost: string | null }
export interface BomView extends BomRow { lines_detail: BomLine[] }
export interface Order {
  id: string; number: string; bom_id: string; product_id: string; qty: string; location_id: string; state: "draft" | "confirmed" | "done" | "cancelled"; scheduled_date: string | null; deadline: string | null;
  note: string | null; lot_code: string | null; expiry_date: string | null; done_at: string | null; unbuilt_at: string | null; total_cost: string | null; created_by: string; created_at: string; updated_at: string;
}
export interface OrderRow extends Order { product_name: string; sku: string; bom_name: string; location_name: string }
export interface Need { product_id: string; sku: string; product_name: string; qty_needed: string; on_hand: string; short: string }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That already exists.");
  if (pgCode(err) === "23503") throw new UserError("That is still used by orders. Switch it off instead.");
  return mapStockError(err);
};
const text = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional();
const optDate = z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional();

// ---------------------------------------------------------------- bills of materials

const bomInput = z.object({
  productId: uuid("Choose the product this makes."),
  name: z.string().trim().max(120).optional(),
  qtyProduced: quantity.optional(),
  note: text(1000),
  lines: z.array(z.object({ productId: uuid("Choose a part for every line."), qty: quantity })).min(1, "Add at least one part.").max(100),
});
export type BomInput = z.input<typeof bomInput>;

async function goods(tx: Tx, ctx: Ctx, id: string, label: string): Promise<Product> {
  const p = await getRow<Product>(tx, ctx, catalogue, "catalog.product", id).catch(() => {
    throw new UserError(`The ${label} doesn't exist or you can't use it.`);
  });
  if (p.kind !== "goods") throw new UserError(`${p.name} is a service, so it can't be made or used up. Only goods have stock.`);
  return p;
}

async function writeLines(tx: Tx, ctx: Ctx, bomId: string, productId: string, lines: { productId: string; qty: string }[]): Promise<void> {
  const seen = new Set<string>();
  await tx.query("DELETE FROM mrp_bom_line WHERE bom_id = $1", [bomId]);
  for (const [i, l] of lines.entries()) {
    if (l.productId === productId) throw new UserError("A product can't be one of its own parts.");
    if (seen.has(l.productId)) throw new UserError("A part is listed twice. Add its quantities together on one line.");
    seen.add(l.productId);
    await goods(tx, ctx, l.productId, "part");
    await tx.query("INSERT INTO mrp_bom_line (tenant_id, bom_id, product_id, qty, seq) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, bomId, l.productId, l.qty, i + 1]);
  }
}

export async function createBom(ctx: Ctx, raw: BomInput): Promise<Bom> {
  const d = check(bomInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const product = await goods(tx, ctx, d.productId, "product");
    const bom = await insertRow<Bom>(tx, ctx, catalogue, BOM, { number: await nextNumber(tx, ctx.tenantId, "manufacturing.bom", "BOM"), name: d.name || product.name, product_id: d.productId, qty_produced: d.qtyProduced ?? "1", note: d.note ?? null, created_by: ctx.userId });
    await writeLines(tx, ctx, bom.id, d.productId, d.lines);
    return bom;
  }).catch(friendly);
}

export async function updateBom(ctx: Ctx, id: string, raw: Partial<BomInput>): Promise<Bom> {
  const d = check(bomInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Bom>(tx, ctx, catalogue, BOM, id);
    const vals: Record<string, unknown> = {};
    if (d.name) vals.name = d.name;
    if (d.qtyProduced) vals.qty_produced = d.qtyProduced;
    if (d.note !== undefined) vals.note = d.note;
    if (d.productId && d.productId !== cur.product_id) {
      if ((await tx.query("SELECT 1 FROM mrp_order WHERE bom_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("Orders already use this bill of materials, so it can't be changed to make a different product.");
      await goods(tx, ctx, d.productId, "product");
      vals.product_id = d.productId;
    }
    const bom = Object.keys(vals).length ? await updateRow<Bom>(tx, ctx, catalogue, BOM, id, vals) : cur;
    if (d.lines) await writeLines(tx, ctx, id, d.productId ?? cur.product_id, d.lines);
    else if (d.productId) await tx.query("DELETE FROM mrp_bom_line WHERE bom_id = $1 AND product_id = $2", [id, d.productId]);
    return bom;
  }).catch(friendly);
}

export async function setBomActive(ctx: Ctx, id: string, active: boolean): Promise<Bom> {
  return withTenant(ctx.tenantId, (tx) => updateRow<Bom>(tx, ctx, catalogue, BOM, id, { is_active: active }));
}

export async function deleteBom(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    if ((await tx.query("SELECT 1 FROM mrp_order WHERE bom_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("Orders use this bill of materials. Switch it off instead of deleting it.");
    await deleteRow(tx, ctx, catalogue, BOM, id);
  }).catch(friendly);
}

export async function listBoms(ctx: Ctx, f: { q?: string; productId?: string; includeInactive?: boolean; page?: number; pageSize?: number } = {}): Promise<{ rows: BomRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOM, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, BOM, "read");
    const showCost = await canActAt(tx, ctx, catalogue, "inventory.move", "view_cost", null);
    const params: unknown[] = [...scope.params];
    const w = [f.includeInactive ? "TRUE" : "b.is_active"];
    if (f.productId) w.push(`b.product_id = $${params.push(f.productId)}`);
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(b.name ILIKE ${q} OR b.number ILIKE ${q} OR p.name ILIKE ${q} OR p.sku ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM mrp_bom WHERE ${scope.sql}) b JOIN product p ON p.id = b.product_id`;
    const rows = await tx.query(
      `SELECT b.id, b.number, b.name, b.product_id, b.qty_produced::text, b.note, b.is_active, b.created_by, b.created_at::text, b.updated_at::text, p.name AS product_name, p.sku,
              (SELECT count(*)::int FROM mrp_bom_line l WHERE l.bom_id = b.id) AS lines,
              CASE WHEN $${params.push(showCost)}::boolean THEN (SELECT round(COALESCE(sum(l.qty * c.cost), 0) / b.qty_produced, 4)::text FROM mrp_bom_line l JOIN product c ON c.id = l.product_id WHERE l.bom_id = b.id) END AS cost
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY b.is_active DESC, b.name, b.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params.slice(0, params.length - 1));
    return { rows: rows.rows as BomRow[], total: total.rows[0].n };
  });
}

export async function getBom(ctx: Ctx, id: string): Promise<BomView> {
  const row = (await listBoms(ctx, { includeInactive: true, pageSize: 200 })).rows.find((r) => r.id === id);
  if (!row) throw new UserError("That bill of materials doesn't exist.");
  return withTenant(ctx.tenantId, async (tx) => {
    const showCost = await canActAt(tx, ctx, catalogue, "inventory.move", "view_cost", null);
    const lines = await tx.query(
      `SELECT l.id, l.product_id, p.sku, p.name AS product_name, l.qty::text, CASE WHEN $2::boolean THEN p.cost::text END AS unit_cost, CASE WHEN $2::boolean THEN round(l.qty * p.cost, 2)::text END AS line_cost
         FROM mrp_bom_line l JOIN product p ON p.id = l.product_id WHERE l.bom_id = $1 ORDER BY l.seq`, [id, showCost]);
    return { ...row, lines_detail: lines.rows as BomLine[] };
  });
}

// ---------------------------------------------------------------- orders

const orderInput = z.object({
  bomId: uuid("Choose what to make."),
  qty: quantity,
  locationId: uuid("Choose the stock location."),
  scheduledDate: optDate,
  deadline: optDate,
  note: text(1000),
  lotCode: text(60),
  expiryDate: optDate,
});
export type OrderInput = z.input<typeof orderInput>;

export async function createOrder(ctx: Ctx, raw: OrderInput): Promise<Order> {
  const d = check(orderInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "create");
    const bom = await getRow<Bom>(tx, ctx, catalogue, BOM, d.bomId);
    if (!bom.is_active) throw new UserError("That bill of materials is switched off.");
    const loc = await getRow<Location>(tx, ctx, catalogue, "inventory.location", d.locationId).catch(() => {
      throw new UserError("That stock location doesn't exist or you can't use it.");
    });
    if (loc.kind !== "internal" || loc.owner_party_id) throw new UserError("Choose one of your own stock locations.");
    return insertRow<Order>(tx, ctx, catalogue, ORDER, {
      number: await nextNumber(tx, ctx.tenantId, "manufacturing.order", "MO"), bom_id: d.bomId, product_id: bom.product_id, qty: d.qty, location_id: d.locationId, scheduled_date: d.scheduledDate ?? null,
      deadline: d.deadline ?? null, note: d.note ?? null, lot_code: d.lotCode ?? null, expiry_date: d.expiryDate ?? null, created_by: ctx.userId,
    });
  }).catch(friendly);
}

export async function updateOrder(ctx: Ctx, id: string, raw: Partial<Pick<OrderInput, "qty" | "scheduledDate" | "deadline" | "note" | "lotCode" | "expiryDate" | "locationId">>): Promise<Order> {
  const d = check(orderInput.pick({ qty: true, scheduledDate: true, deadline: true, note: true, lotCode: true, expiryDate: true, locationId: true }).partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Order>(tx, ctx, catalogue, ORDER, id);
    if (cur.state === "done" || cur.state === "cancelled") throw new UserError("A finished or cancelled order can't be changed.");
    if (cur.state === "confirmed" && (d.qty || d.locationId)) throw new UserError("A confirmed order's quantity and location are fixed. Cancel it and make a new one.");
    const vals: Record<string, unknown> = {};
    const set = (k: string, v: unknown) => { if (v !== undefined) vals[k] = v; };
    set("qty", d.qty); set("location_id", d.locationId); set("scheduled_date", d.scheduledDate); set("deadline", d.deadline); set("note", d.note); set("lot_code", d.lotCode); set("expiry_date", d.expiryDate);
    return Object.keys(vals).length ? updateRow<Order>(tx, ctx, catalogue, ORDER, id, vals) : cur;
  }).catch(friendly);
}

/** The parts an order needs against what is on the shelf at its location, summed in the database. */
async function needsTx(tx: Tx, orderId: string, confirmed: boolean): Promise<Need[]> {
  const r = await tx.query(
    confirmed
      ? `SELECT l.product_id, p.sku, p.name AS product_name, l.qty_needed::text, COALESCE((SELECT sum(b.qty) FROM stock_balance b WHERE b.product_id = l.product_id AND b.location_id = o.location_id), 0)::text AS on_hand
           FROM mrp_order o JOIN mrp_order_line l ON l.order_id = o.id JOIN product p ON p.id = l.product_id WHERE o.id = $1 ORDER BY l.seq`
      : `SELECT bl.product_id, p.sku, p.name AS product_name, round(bl.qty * o.qty / b.qty_produced, 6)::text AS qty_needed, COALESCE((SELECT sum(sb.qty) FROM stock_balance sb WHERE sb.product_id = bl.product_id AND sb.location_id = o.location_id), 0)::text AS on_hand
           FROM mrp_order o JOIN mrp_bom b ON b.id = o.bom_id JOIN mrp_bom_line bl ON bl.bom_id = b.id JOIN product p ON p.id = bl.product_id WHERE o.id = $1 ORDER BY bl.seq`,
    [orderId],
  );
  const out: Need[] = [];
  for (const x of r.rows) out.push({ ...x, short: (await tx.query("SELECT greatest($1::numeric - $2::numeric, 0)::text AS s", [x.qty_needed, x.on_hand])).rows[0].s });
  return out;
}

export async function orderNeeds(ctx: Ctx, id: string): Promise<Need[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<Order>(tx, ctx, catalogue, ORDER, id);
    return needsTx(tx, id, o.state !== "draft");
  });
}

/** Lock the parts list in. The order can then be made once everything is on the shelf. */
export async function confirmOrder(ctx: Ctx, id: string): Promise<Order> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<Order>(tx, ctx, catalogue, ORDER, id);
    if (o.state !== "draft") throw new UserError("Only a draft order can be confirmed.");
    const needs = await needsTx(tx, id, false);
    if (!needs.length) throw new UserError("The bill of materials has no parts.");
    await tx.query("DELETE FROM mrp_order_line WHERE order_id = $1", [id]);
    for (const [i, n] of needs.entries()) await tx.query("INSERT INTO mrp_order_line (tenant_id, order_id, product_id, qty_needed, seq) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, id, n.product_id, n.qty_needed, i + 1]);
    await createWorkOrdersTx(tx, ctx, o);
    return updateRow<Order>(tx, ctx, catalogue, ORDER, id, { state: "confirmed" });
  }).catch(friendly);
}

/**
 * Make it: the parts leave the location (batches by earliest expiry first) into production, and the finished goods come out of production into the same location,
 * valued at what the parts cost. Needs everything on the shelf; nothing is partly done. Batch-tracked products need a batch code on the order.
 */
export async function produceOrder(ctx: Ctx, id: string, extra: { lotCode?: string; expiryDate?: string } = {}): Promise<Order> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ORDER, "produce", null);
    const o = await getRow<Order>(tx, ctx, catalogue, ORDER, id);
    if (o.state !== "confirmed") throw new UserError("Only a confirmed order can be made.");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`mrp:${id}`]);
    await assertWorkOrdersDoneTx(tx, id);
    const needs = await needsTx(tx, id, true);
    const short = needs.filter((n) => Number(n.short) > 0);
    if (short.length) throw new UserError(`Not enough on the shelf: ${short.map((n) => `${n.product_name} (${n.short} short)`).join(", ")}.`);
    const product = await goods(tx, ctx, o.product_id, "product");
    const lotCode = extra.lotCode || o.lot_code || undefined;
    const expiry = extra.expiryDate || o.expiry_date || undefined;
    if (product.tracking !== "none" && !lotCode) throw new UserError("Enter the batch number for the finished product.");
    const costs: string[] = [];
    for (const n of needs) {
      const moves = await consumeStockTx(tx, ctx, { productId: n.product_id, fromLocationId: o.location_id, qty: n.qty_needed, toKind: "production", refType: "mrp_order", refId: id, note: `Used for ${o.number}` });
      for (const m of moves) costs.push((await tx.query("SELECT ($1::numeric * $2::numeric)::text AS c", [m.qty, m.unit_cost])).rows[0].c);
    }
    const total = (await tx.query("SELECT COALESCE(sum(x::numeric), 0)::numeric(20,2)::text AS t FROM unnest($1::text[]) x", [costs])).rows[0].t as string;
    // By-products take their share of the cost; the main product carries the rest. Together they add up to the cost of the parts.
    const bys = await byProductsForOrderTx(tx, o);
    const shareTotal = bys.reduce((n, b) => n + Number(b.cost_share_pct), 0);
    const mainCost = (await tx.query("SELECT round($1::numeric * (100 - $2::numeric) / 100, 2)::text AS c", [total, String(shareTotal)])).rows[0].c as string;
    const unit = (await tx.query("SELECT round($1::numeric / $2::numeric, 6)::text AS u", [mainCost, o.qty])).rows[0].u as string;
    await produceStockTx(tx, ctx, { productId: o.product_id, toLocationId: o.location_id, qty: o.qty, unitCost: unit, lotCode, expiryDate: expiry, refType: "mrp_order", refId: id, note: `Made by ${o.number}` });
    for (const b of bys) {
      const byUnit = (await tx.query("SELECT round($1::numeric * $2::numeric / 100 / $3::numeric, 6)::text AS u", [total, b.cost_share_pct, b.qty])).rows[0].u as string;
      await produceStockTx(tx, ctx, { productId: b.product_id, toLocationId: o.location_id, qty: b.qty, unitCost: byUnit, refType: "mrp_order", refId: id, note: `By-product of ${o.number}` });
    }
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'manufacturing.produce','manufacturing.order',$3,$4)", [ctx.tenantId, ctx.userId, id, JSON.stringify({ qty: o.qty, totalCost: total })]);
    const row = await updateRow<Order>(tx, ctx, catalogue, ORDER, id, { state: "done", done_at: new Date().toISOString(), total_cost: total, lot_code: lotCode ?? null, expiry_date: expiry ?? null });
    // What the parts cost is shown only to people who may see costs.
    return (await canActAt(tx, ctx, catalogue, "inventory.move", "view_cost", null)) ? row : { ...row, total_cost: null };
  }).catch(friendly);
}

/**
 * Take a made order apart again: every stock movement it made is reversed together, so the finished goods (and by-products) leave the location and the parts
 * come back at the cost they had. If the finished goods are no longer on the shelf (they were sold), nothing is changed and the missing amount is named.
 */
export async function unbuildOrder(ctx: Ctx, id: string): Promise<Order> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, ORDER, "produce", null);
    const o = await getRow<Order>(tx, ctx, catalogue, ORDER, id);
    if (o.state !== "done") throw new UserError("Only a made order can be unbuilt.");
    if (o.unbuilt_at) throw new UserError("This order was already unbuilt.");
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`mrp:${id}`]);
    // Finished goods first (they leave the shelf), then the parts (they come back), so a shortfall shows up before anything else is touched.
    const moves = (await tx.query(
      `SELECT m.id, (m.product_id = $2) AS finished FROM stock_move m
        WHERE m.ref_type = 'mrp_order' AND m.ref_id = $1 AND m.reverses_move_id IS NULL AND NOT EXISTS (SELECT 1 FROM stock_move r WHERE r.reverses_move_id = m.id)
        ORDER BY (m.to_location_id = $3) DESC, m.created_at`,
      [id, o.product_id, o.location_id],
    )).rows as { id: string }[];
    if (!moves.length) throw new UserError("There are no stock movements to take back.");
    for (const m of moves) await reverseMoveTx(tx, ctx, m.id, `Unbuild of ${o.number}`);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id) VALUES ($1,$2,'manufacturing.unbuild','manufacturing.order',$3)", [ctx.tenantId, ctx.userId, id]);
    await tx.query("UPDATE mrp_order SET unbuilt_at = now(), unbuilt_by = $2, updated_at = now() WHERE id = $1", [id, ctx.userId]);
    return getRow<Order>(tx, ctx, catalogue, ORDER, id);
  }).catch(mapStockError).catch(friendly);
}

export async function cancelOrder(ctx: Ctx, id: string): Promise<Order> {
  return withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<Order>(tx, ctx, catalogue, ORDER, id);
    if (o.state === "done") throw new UserError("This order was already made. Reverse the stock movements from Inventory if it was a mistake.");
    if (o.state === "cancelled") throw new UserError("This order is already cancelled.");
    return updateRow<Order>(tx, ctx, catalogue, ORDER, id, { state: "cancelled" });
  });
}

export async function deleteOrder(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const o = await getRow<Order>(tx, ctx, catalogue, ORDER, id);
    if (o.state !== "draft" && o.state !== "cancelled") throw new UserError("Only a draft or cancelled order can be deleted.");
    await deleteRow(tx, ctx, catalogue, ORDER, id);
  }).catch(friendly);
}

export interface OrderFilter { id?: string; q?: string; states?: Order["state"][]; productId?: string; late?: boolean; page?: number; pageSize?: number }

export async function listOrders(ctx: Ctx, f: OrderFilter = {}): Promise<{ rows: OrderRow[]; total: number }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ORDER, "read");
    const params: unknown[] = [...scope.params];
    const w = ["TRUE"];
    if (f.id) w.push(`o.id = $${params.push(f.id)}`);
    if (f.states?.length) w.push(`o.state = ANY($${params.push(f.states)}::text[])`);
    if (f.productId) w.push(`o.product_id = $${params.push(f.productId)}`);
    if (f.late) w.push("o.state IN ('draft','confirmed') AND o.deadline < current_date");
    if (f.q?.trim()) {
      const q = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      w.push(`(o.number ILIKE ${q} OR p.name ILIKE ${q} OR p.sku ILIKE ${q})`);
    }
    const size = Math.min(f.pageSize ?? 25, 200);
    const src = `(SELECT * FROM mrp_order WHERE ${scope.sql}) o JOIN product p ON p.id = o.product_id JOIN mrp_bom b ON b.id = o.bom_id JOIN location l ON l.id = o.location_id`;
    const showCost = await canActAt(tx, ctx, catalogue, "inventory.move", "view_cost", null);
    const rows = await tx.query(
      `SELECT o.id, o.number, o.bom_id, o.product_id, o.qty::text, o.location_id, o.state, o.scheduled_date::text, o.deadline::text, o.note, o.lot_code, o.expiry_date::text, o.done_at::text, o.unbuilt_at::text,
              CASE WHEN $${params.push(showCost)}::boolean THEN o.total_cost::text END AS total_cost, o.created_by, o.created_at::text, o.updated_at::text,
              p.name AS product_name, p.sku, b.name AS bom_name, l.name AS location_name
         FROM ${src} WHERE ${w.join(" AND ")} ORDER BY (o.state IN ('draft','confirmed')) DESC, o.scheduled_date NULLS LAST, o.created_at DESC, o.id LIMIT ${size} OFFSET ${((f.page ?? 1) - 1) * size}`,
      params,
    );
    const total = await tx.query(`SELECT count(*)::int AS n FROM ${src} WHERE ${w.join(" AND ")}`, params.slice(0, params.length - 1));
    return { rows: rows.rows as OrderRow[], total: total.rows[0].n };
  });
}

export async function getOrder(ctx: Ctx, id: string): Promise<OrderRow> {
  const r = (await listOrders(ctx, { id, pageSize: 1 })).rows[0];
  if (!r) throw new UserError("That order doesn't exist.");
  return r;
}

export async function listBuildableLocations(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ORDER, "read");
    return (await tx.query("SELECT id, name FROM location WHERE kind = 'internal' AND owner_party_id IS NULL AND is_active ORDER BY name")).rows;
  });
}
