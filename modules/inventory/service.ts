import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { getRow, insertRow, listRows, updateRow } from "@/platform/data/crud";
import { UserError, pgCode, uniqueViolation } from "@/platform/errors";
import { emit } from "@/platform/events";
import { assertCan, assertCanActAt, assertCanCreateAt, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { resolvePutawayTx } from "./putaway";
import type { Product } from "../catalog/service";

const MOVE = "inventory.move";
const LOCATION = "inventory.location";
const LOT = "inventory.lot";

export interface Location {
  id: string;
  outlet_id: string;
  name: string;
  kind: "internal" | "supplier" | "customer" | "adjustment" | "production";
  owner_party_id: string | null;
  is_active: boolean;
}
export interface Lot {
  id: string;
  product_id: string;
  code: string;
  owner_party_id: string | null;
  expiry_date: string | null;
  received_on: string;
  unit_cost: string;
}
export interface Move {
  id: string;
  outlet_id: string;
  product_id: string;
  lot_id: string | null;
  from_location_id: string;
  to_location_id: string;
  qty: string;
  unit_cost: string;
  ref_type: string | null;
  ref_id: string | null;
  reverses_move_id: string | null;
  note: string | null;
  moved_at: string;
}

export type PickStrategy = "fefo" | "fifo";

// ---------------------------------------------------------------- input rules

const qty = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,17}(\.\d{1,6})?$/.test(v) && Number(v) > 0, "Enter a quantity greater than zero (up to 6 decimals).");
const qtyOrZero = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,17}(\.\d{1,6})?$/.test(v), "Enter a quantity of zero or more (up to 6 decimals).");
const cost = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => /^\d{1,14}(\.\d{1,6})?$/.test(v), "Enter a cost like 12.5 (up to 6 decimals, not negative).");
const uuid = z.string().uuid("Choose from the list.");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD.");

function check<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new UserError(r.error.issues[0]?.message ?? "Check the details and try again.");
  return r.data;
}

/** Turn database refusals into messages a storekeeper understands. */
export function mapStockError(err: unknown): never {
  const msg = (err as Error)?.message ?? "";
  if (pgCode(err) === "23514" && msg.includes("insufficient stock")) throw new UserError("There isn't enough stock there.");
  if (pgCode(err) === "23514" && msg.includes("different owners")) throw new UserError("Stock owned by a client can't be mixed with your own stock.");
  if (uniqueViolation(err)?.includes("reversed_once")) throw new UserError("That movement has already been reversed.");
  if (uniqueViolation(err)?.includes("lot_code")) throw new UserError("That batch code is already used for this product.");
  throw err;
}

// ---------------------------------------------------------------- locations

export const listLocations = (ctx: Ctx) =>
  withTenant(ctx.tenantId, (tx) => listRows<Location>(tx, ctx, catalogue, LOCATION, { orderBy: "name", limit: 500 })).then((r) => r.rows);

const locationInput = z.object({
  outletId: uuid,
  name: z.string().trim().min(1, "Enter a name.").max(100),
  ownerPartyId: z.string().uuid().nullable().optional().or(z.literal("").transform(() => null)),
});

/** Physical stock locations (a room, shelf area or warehouse). A client's own stock gets a location with an owner. */
export async function createLocation(ctx: Ctx, input: z.input<typeof locationInput>): Promise<Location> {
  const d = check(locationInput, input);
  return withTenant(ctx.tenantId, (tx) =>
    insertRow<Location>(tx, ctx, catalogue, LOCATION, { outlet_id: d.outletId, name: d.name, kind: "internal", owner_party_id: d.ownerPartyId ?? null }),
  ).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("This outlet already has a location with that name.");
    if (pgCode(e) === "23503") throw new UserError("Choose an existing outlet and client.");
    throw e;
  });
}

export async function renameLocation(ctx: Ctx, id: string, patch: { name?: string; isActive?: boolean }): Promise<Location> {
  const values: Record<string, unknown> = {};
  if (patch.name !== undefined) values.name = check(z.string().trim().min(1, "Enter a name.").max(100), patch.name);
  if (patch.isActive !== undefined) values.is_active = patch.isActive;
  return withTenant(ctx.tenantId, (tx) => updateRow<Location>(tx, ctx, catalogue, LOCATION, id, values)).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("This outlet already has a location with that name.");
    throw e;
  });
}

async function virtualLocation(tx: Tx, ctx: Ctx, kind: Location["kind"]): Promise<Location> {
  const r = await listRows<Location>(tx, ctx, catalogue, LOCATION, { where: { kind }, limit: 1 });
  const loc = r.rows[0];
  if (!loc) throw new UserError(`No "${kind}" place is set up.`);
  return loc;
}

async function internalLocation(tx: Tx, ctx: Ctx, id: string, label: string): Promise<Location> {
  const loc = await getRow<Location>(tx, ctx, catalogue, LOCATION, id).catch(() => {
    throw new UserError(`The ${label} location doesn't exist or you can't use it.`);
  });
  if (loc.kind !== "internal") throw new UserError(`The ${label} must be a stock location.`);
  if (!loc.is_active) throw new UserError(`The ${label} location is switched off.`);
  return loc;
}

// ---------------------------------------------------------------- moving stock

async function recordMove(
  tx: Tx,
  ctx: Ctx,
  m: { outletId: string; productId: string; lotId: string | null; from: Location; to: Location; qty: string; unitCost: string; refType?: string | null; refId?: string | null; reverses?: string | null; note?: string | null },
): Promise<Move> {
  // The person must be allowed to create movements at the outlet that loses stock and at the one that gains it.
  await assertCanCreateAt(tx, ctx, catalogue, MOVE, m.from.outlet_id);
  if (m.to.outlet_id !== m.from.outlet_id) await assertCanCreateAt(tx, ctx, catalogue, MOVE, m.to.outlet_id);
  const move = await insertRow<Move>(
    tx,
    ctx,
    catalogue,
    MOVE,
    {
      outlet_id: m.outletId,
      product_id: m.productId,
      lot_id: m.lotId,
      from_location_id: m.from.id,
      to_location_id: m.to.id,
      qty: m.qty,
      unit_cost: m.unitCost,
      ref_type: m.refType ?? null,
      ref_id: m.refId ?? null,
      reverses_move_id: m.reverses ?? null,
      note: m.note ?? null,
      created_by: ctx.userId,
    },
    { audit: false },
  );
  // Modules that care about stock changes (stock valuation in the ledger, ...) react inside this same transaction.
  await emit(tx, ctx, "stock.move", { move, from: m.from, to: m.to });
  return move;
}

async function product(tx: Tx, ctx: Ctx, id: string): Promise<Product> {
  const p = await getRow<Product>(tx, ctx, catalogue, "catalog.product", id).catch(() => {
    throw new UserError("That product doesn't exist.");
  });
  if (!p.is_active) throw new UserError("That product is inactive.");
  if (p.kind !== "goods") throw new UserError("Services don't have stock.");
  return p;
}

const receiveInput = z.object({
  productId: uuid,
  toLocationId: uuid,
  qty,
  unitCost: cost.optional(),
  lotCode: z.string().trim().max(60).optional(),
  expiryDate: date.optional().or(z.literal("").transform(() => undefined)),
  refType: z.string().max(40).nullable().optional(),
  refId: z.string().uuid().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
  /** Where it comes from: a supplier (the default), or the production place when it was made here. */
  source: z.enum(["supplier", "production"]).optional(),
  /** Follow the company's putaway rules (the default). Pass false to put it exactly where you said. */
  putaway: z.boolean().optional(),
});

/**
 * Stock comes in from a supplier (or, into a client's own location, from that client). Batch-tracked products need a
 * batch code (and an expiry date if they expire). The batch's unit cost is the weighted average of what it cost.
 */
/** Same as receiveStock, inside a transaction the caller already owns (so it can be combined with other changes). */
export async function receiveStockTx(tx: Tx, ctx: Ctx, input: z.input<typeof receiveInput>): Promise<Move> {
  const d = check(receiveInput, input);
    const p = await product(tx, ctx, d.productId);
    await lockProduct(tx, p.id);
    const toId = d.putaway === false ? d.toLocationId : await resolvePutawayTx(tx, p.id, (p as { category_id?: string | null }).category_id ?? null, d.toLocationId);
    const to = await internalLocation(tx, ctx, toId, "receiving");
    const from = await virtualLocation(tx, ctx, to.owner_party_id ? "customer" : (d.source ?? "supplier"));
    const owned = to.owner_party_id !== null;
    const unitCost = owned ? "0" : (d.unitCost ?? p.cost);

    let lotId: string | null = null;
    if (p.tracking !== "none") {
      if (!d.lotCode) throw new UserError("Enter the batch number for this product.");
      if (p.tracking === "lot_expiry" && !d.expiryDate) throw new UserError("Enter the expiry date for this product.");
      if (p.tracking === "serial") {
        // One serial number is one unit, and a number still in stock can't arrive a second time. (A unit sold and brought back can.)
        if (Number(d.qty) !== 1) throw new UserError("A serial number is one unit. Receive each serial number on its own, or list them all together.");
        const inStock = await tx.query("SELECT COALESCE(sum(b.qty), 0)::text AS n FROM lot l JOIN stock_balance b ON b.lot_id = l.id JOIN location loc ON loc.id = b.location_id AND loc.kind = 'internal' WHERE l.product_id = $1 AND l.code = $2 AND l.owner_party_id IS NOT DISTINCT FROM $3", [p.id, d.lotCode, to.owner_party_id]);
        if (Number(inStock.rows[0].n) > 0) throw new UserError(`Serial number ${d.lotCode} is already in stock.`);
      }
      lotId = await upsertLot(tx, ctx, { productId: p.id, code: d.lotCode, ownerPartyId: to.owner_party_id, expiryDate: p.tracking === "lot_expiry" ? d.expiryDate! : null, qty: d.qty, unitCost, owned });
    } else if (d.lotCode) {
      throw new UserError("This product isn't tracked by batch.");
    }
    return recordMove(tx, ctx, { outletId: to.outlet_id, productId: p.id, lotId, from, to, qty: d.qty, unitCost, refType: d.refType, refId: d.refId, note: d.note });
}

const returnInput = z.object({
  productId: uuid,
  toLocationId: uuid,
  qty,
  unitCost: cost.optional(),
  refType: z.string().max(40).nullable().optional(),
  refId: z.string().uuid().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

/** A customer brings goods back: stock returns from the customer place into one of our own locations. Batch-tracked products are returned through a receipt instead. */
export async function returnStockTx(tx: Tx, ctx: Ctx, input: z.input<typeof returnInput>): Promise<Move> {
  const d = check(returnInput, input);
  const p = await product(tx, ctx, d.productId);
  if (p.tracking !== "none") throw new UserError("Batch-tracked products can't be restocked automatically. Receive them back from Inventory with their batch.");
  await lockProduct(tx, p.id);
  const to = await internalLocation(tx, ctx, d.toLocationId, "receiving");
  const from = await virtualLocation(tx, ctx, "customer");
  const unitCost = to.owner_party_id ? "0" : (d.unitCost ?? p.cost);
  return recordMove(tx, ctx, { outletId: to.outlet_id, productId: p.id, lotId: null, from, to, qty: d.qty, unitCost, refType: d.refType, refId: d.refId, note: d.note });
}

export function receiveStock(ctx: Ctx, input: z.input<typeof receiveInput>): Promise<Move> {
  return withTenant(ctx.tenantId, (tx) => receiveStockTx(tx, ctx, input)).catch(mapStockError);
}

async function upsertLot(
  tx: Tx,
  ctx: Ctx,
  l: { productId: string; code: string; ownerPartyId: string | null; expiryDate: string | null; qty: string; unitCost: string; owned: boolean },
): Promise<string> {
  const found = await tx.query(
    "SELECT id, expiry_date::text AS expiry FROM lot WHERE product_id = $1 AND code = $2 AND owner_party_id IS NOT DISTINCT FROM $3",
    [l.productId, l.code, l.ownerPartyId],
  );
  if (!found.rowCount) {
    await assertCan(tx, ctx, catalogue, LOT, "create");
    const r = await tx.query("INSERT INTO lot (tenant_id, product_id, code, owner_party_id, expiry_date, unit_cost) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [
      ctx.tenantId,
      l.productId,
      l.code,
      l.ownerPartyId,
      l.expiryDate,
      l.unitCost,
    ]);
    return r.rows[0].id as string;
  }
  const row = found.rows[0];
  if (l.expiryDate && row.expiry && row.expiry !== l.expiryDate) throw new UserError(`Batch ${l.code} already exists with expiry ${row.expiry}. Use the same expiry date or a new batch number.`);
  if (!l.owned) {
    // Weighted average with what the company already holds of this batch.
    await tx.query(
      `UPDATE lot SET unit_cost = CASE WHEN h.q + $3::numeric = 0 THEN $2::numeric
                                       ELSE round((lot.unit_cost * h.q + $3::numeric * $2::numeric) / (h.q + $3::numeric), 6) END
         FROM (SELECT COALESCE(sum(b.qty), 0) AS q FROM stock_balance b JOIN location x ON x.id = b.location_id
                WHERE b.lot_id = $1 AND x.kind = 'internal' AND x.owner_party_id IS NULL) h
        WHERE lot.id = $1`,
      [row.id, l.unitCost, l.qty],
    );
  }
  return row.id as string;
}

interface Allocation {
  lot_id: string | null;
  take: string;
  unit_cost: string;
}

/**
 * One stock operation per product at a time (per company). The app role can't take row locks on the ledger tables
 * (that would need UPDATE rights), so serialise with an advisory lock; the database still refuses negative stock.
 */
async function lockProduct(tx: Tx, productId: string): Promise<void> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`stock:${productId}`]);
}

/**
 * Decide which batches to take from, oldest-expiry first (FEFO) or oldest-received first (FIFO).
 * Expired batches are skipped unless allowed. Rows are locked so two people can't take the same stock.
 * All arithmetic is exact (done in the database).
 */
async function allocate(
  tx: Tx,
  p: Product,
  from: Location,
  wanted: string,
  opts: { strategy: PickStrategy; lotId?: string | null; allowExpired?: boolean },
): Promise<Allocation[]> {
  const order = opts.strategy === "fifo" ? "l.received_on, l.created_at, b.id" : "l.expiry_date NULLS LAST, l.received_on, l.created_at, b.id";
  await lockProduct(tx, p.id);
  const r = await tx.query(
    `WITH cand AS (
       SELECT b.id AS bid, b.lot_id, b.qty,
              CASE WHEN b.lot_id IS NOT NULL THEN l.unit_cost ELSE 0 END AS lot_cost,
              row_number() OVER (ORDER BY ${order}) AS n
         FROM stock_balance b LEFT JOIN lot l ON l.id = b.lot_id
        WHERE b.product_id = $1 AND b.location_id = $2 AND b.qty > 0
          AND ($4::uuid IS NULL OR b.lot_id = $4)
          AND ($5 OR l.expiry_date IS NULL OR l.expiry_date >= current_date)
     ), run AS (
       SELECT *, sum(qty) OVER (ORDER BY n) AS cum FROM cand
     )
     SELECT lot_id, lot_cost,
            LEAST(qty, $3::numeric - (cum - qty)) AS take
       FROM run WHERE $3::numeric - (cum - qty) > 0 ORDER BY n`,
    [p.id, from.id, wanted, opts.lotId ?? null, !!opts.allowExpired],
  );

  // Cost of what leaves: the batch's own cost, or the product's moving average for untracked stock. Client-owned stock costs nothing.
  const avg = await tx.query("SELECT CASE WHEN qty > 0 THEN round(value / qty, 6) ELSE NULL END AS avg FROM stock_value WHERE product_id = $1", [p.id]);
  const average = (avg.rows[0]?.avg as string | null) ?? p.cost;
  const rows: Allocation[] = r.rows.map((x) => ({
    lot_id: x.lot_id,
    take: x.take,
    unit_cost: from.owner_party_id ? "0" : x.lot_id ? x.lot_cost : average,
  }));

  const total = await tx.query("SELECT $1::numeric - COALESCE(sum(t::numeric), 0) AS short FROM unnest($2::text[]) AS t", [wanted, rows.map((x) => x.take)]);
  if (Number(total.rows[0].short) > 0) {
    const where = opts.lotId ? " in that batch" : opts.allowExpired ? "" : " (expired batches aren't used)";
    throw new UserError(`There isn't enough stock${where}. Short by ${trim(total.rows[0].short)}.`);
  }
  return rows;
}

const trim = (n: string) => n.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

const issueInput = z.object({
  productId: uuid,
  fromLocationId: uuid,
  qty,
  toLocationId: uuid.optional().or(z.literal("").transform(() => undefined)),
  strategy: z.enum(["fefo", "fifo"]).default("fefo"),
  lotId: z.string().uuid().nullable().optional().or(z.literal("").transform(() => null)),
  allowExpired: z.boolean().default(false),
  /** Where it goes when no place is named: a customer (the default), or the production place when used up making something. */
  toKind: z.enum(["customer", "production"]).optional(),
  refType: z.string().max(40).nullable().optional(),
  refId: z.string().uuid().nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

/** Stock goes out to a customer. Batches are chosen by FEFO (default) or FIFO; the cost of each batch is recorded. */
/** Same as issueStock, inside a transaction the caller already owns (so it can be combined with other changes). */
export async function issueStockTx(tx: Tx, ctx: Ctx, input: z.input<typeof issueInput>): Promise<Move[]> {
  const d = check(issueInput, input);
    const p = await product(tx, ctx, d.productId);
    const from = await internalLocation(tx, ctx, d.fromLocationId, "source");
    const to = d.toLocationId ? await getRow<Location>(tx, ctx, catalogue, LOCATION, d.toLocationId) : await virtualLocation(tx, ctx, d.toKind ?? "customer");
    if (to.kind !== "customer" && to.kind !== "production") throw new UserError("Issued stock must go to a customer place. Use a transfer to move between locations.");
    const parts = await allocate(tx, p, from, d.qty, { strategy: d.strategy, lotId: d.lotId, allowExpired: d.allowExpired });
    const moves: Move[] = [];
    for (const a of parts) moves.push(await recordMove(tx, ctx, { outletId: from.outlet_id, productId: p.id, lotId: a.lot_id, from, to, qty: a.take, unitCost: a.unit_cost, refType: d.refType, refId: d.refId, note: d.note }));
    return moves;
}

export function issueStock(ctx: Ctx, input: z.input<typeof issueInput>): Promise<Move[]> {
  return withTenant(ctx.tenantId, (tx) => issueStockTx(tx, ctx, input)).catch(mapStockError);
}

const transferInput = z.object({
  productId: uuid,
  fromLocationId: uuid,
  toLocationId: uuid,
  qty,
  strategy: z.enum(["fefo", "fifo"]).default("fefo"),
  lotId: z.string().uuid().nullable().optional().or(z.literal("").transform(() => null)),
  note: z.string().max(500).nullable().optional(),
});

/** Move stock between two stock locations (possibly in different outlets). Batches and their costs travel with it. */
/** Same as transferStock, inside a transaction the caller already owns (so it can be combined with other changes). */
export async function transferStockTx(tx: Tx, ctx: Ctx, input: z.input<typeof transferInput>): Promise<Move[]> {
  const d = check(transferInput, input);
  if (d.fromLocationId === d.toLocationId) throw new UserError("Choose two different locations.");
    const p = await product(tx, ctx, d.productId);
    const from = await internalLocation(tx, ctx, d.fromLocationId, "source");
    const to = await internalLocation(tx, ctx, d.toLocationId, "destination");
    if (from.owner_party_id !== to.owner_party_id) throw new UserError("Stock owned by a client can't be mixed with your own stock.");
    const parts = await allocate(tx, p, from, d.qty, { strategy: d.strategy, lotId: d.lotId, allowExpired: true });
    const moves: Move[] = [];
    for (const a of parts) moves.push(await recordMove(tx, ctx, { outletId: from.outlet_id, productId: p.id, lotId: a.lot_id, from, to, qty: a.take, unitCost: a.unit_cost, note: d.note }));
    return moves;
}

export function transferStock(ctx: Ctx, input: z.input<typeof transferInput>): Promise<Move[]> {
  return withTenant(ctx.tenantId, (tx) => transferStockTx(tx, ctx, input)).catch(mapStockError);
}

const adjustInput = z.object({
  productId: uuid,
  locationId: uuid,
  lotId: z.string().uuid().nullable().optional().or(z.literal("").transform(() => null)),
  countedQty: qtyOrZero,
  note: z.string().max(500).nullable().optional(),
});

/** A stock count: set what is really there. The difference is booked against the "Stock adjustments" place. */
export async function adjustStock(ctx: Ctx, input: z.input<typeof adjustInput>): Promise<Move | null> {
  const d = check(adjustInput, input);
  return withTenant(ctx.tenantId, async (tx) => {
    const p = await product(tx, ctx, d.productId);
    await lockProduct(tx, p.id);
    const loc = await internalLocation(tx, ctx, d.locationId, "counted");
    await assertCanActAt(tx, ctx, catalogue, MOVE, "adjust", loc.outlet_id);
    if (p.tracking !== "none" && !d.lotId) throw new UserError(p.tracking === "serial" ? "Choose the serial number you counted." : "Choose the batch you counted.");
    if (p.tracking === "serial" && Number(d.countedQty) > 1) throw new UserError("A serial number is one unit: count it as 0 or 1.");

    const cur = await tx.query(
      `SELECT $3::numeric - COALESCE((SELECT qty FROM stock_balance WHERE product_id = $1 AND location_id = $2 AND lot_key = COALESCE($4::uuid, '00000000-0000-0000-0000-000000000000'::uuid)), 0) AS diff`,
      [p.id, loc.id, d.countedQty, d.lotId ?? null],
    );
    const diff: string = cur.rows[0].diff;
    const sign = Number(diff) > 0 ? 1 : Number(diff) < 0 ? -1 : 0;
    if (sign === 0) return null;
    const amount = diff.replace("-", "");
    const adj = await virtualLocation(tx, ctx, "adjustment");

    let unitCost = "0";
    if (!loc.owner_party_id) {
      if (d.lotId) unitCost = (await tx.query("SELECT unit_cost FROM lot WHERE id = $1", [d.lotId])).rows[0]?.unit_cost ?? p.cost;
      else {
        const avg = await tx.query("SELECT CASE WHEN qty > 0 THEN round(value / qty, 6) END AS avg FROM stock_value WHERE product_id = $1", [p.id]);
        unitCost = avg.rows[0]?.avg ?? p.cost;
      }
    }
    return recordMove(tx, ctx, {
      outletId: loc.outlet_id,
      productId: p.id,
      lotId: d.lotId ?? null,
      from: sign > 0 ? adj : loc,
      to: sign > 0 ? loc : adj,
      qty: amount,
      unitCost,
      refType: "count",
      note: d.note ?? "Stock count",
    });
  }).catch(mapStockError);
}

/** Undo a movement with an opposite one. Each movement can be reversed once, and only if the stock is still there. */
export async function reverseMove(ctx: Ctx, moveId: string, note?: string): Promise<Move> {
  return withTenant(ctx.tenantId, (tx) => reverseMoveTx(tx, ctx, moveId, note)).catch(mapStockError);
}

/** The same inside a transaction someone else holds (an unbuild reverses a whole set of movements together, or none). */
export async function reverseMoveTx(tx: Tx, ctx: Ctx, moveId: string, note?: string): Promise<Move> {
  const m = await getRow<Move>(tx, ctx, catalogue, MOVE, moveId).catch(() => {
    throw new UserError("That movement doesn't exist or you can't see it.");
  });
  await assertCanActAt(tx, ctx, catalogue, MOVE, "reverse", m.outlet_id);
  await lockProduct(tx, m.product_id);
  if (m.reverses_move_id) throw new UserError("A reversal can't be reversed. Make a new movement instead.");
  const from = await getRow<Location>(tx, ctx, catalogue, LOCATION, m.to_location_id);
  const to = await getRow<Location>(tx, ctx, catalogue, LOCATION, m.from_location_id);
  return recordMove(tx, ctx, { outletId: m.outlet_id, productId: m.product_id, lotId: m.lot_id, from, to, qty: m.qty, unitCost: m.unit_cost, refType: m.ref_type, refId: m.ref_id, reverses: m.id, note: note ?? "Reversal" });
}

// ---------------------------------------------------------------- reports

export interface StockRow {
  product_id: string;
  sku: string;
  product_name: string;
  uom: string;
  location_id: string;
  location_name: string;
  outlet_id: string;
  owner_name: string | null;
  lot_id: string | null;
  lot_code: string | null;
  expiry_date: string | null;
  qty: string;
  /** Only present for people allowed to view costs. */
  unit_cost?: string | null;
  value?: string | null;
}

/** What is where, limited to the outlets you may see. Costs are included only if you may view them. */
export async function stockReport(ctx: Ctx, f: { productId?: string; locationId?: string; q?: string; expiringWithinDays?: number } = {}): Promise<StockRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "inventory.balance", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "inventory.balance", "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.productId) extra.push(`b.product_id = $${params.push(f.productId)}`);
    if (f.locationId) extra.push(`b.location_id = $${params.push(f.locationId)}`);
    if (f.q?.trim()) {
      const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      extra.push(`(p.name ILIKE ${p} OR p.sku ILIKE ${p} OR p.barcode ILIKE ${p} OR l.code ILIKE ${p})`);
    }
    if (f.expiringWithinDays !== undefined) extra.push(`l.expiry_date IS NOT NULL AND l.expiry_date <= current_date + $${params.push(f.expiringWithinDays)}::int`);
    const showCost = await canActAt(tx, ctx, catalogue, MOVE, "view_cost", null);
    const { rows } = await tx.query(
      `WITH b AS (SELECT * FROM stock_balance WHERE ${scope.sql} AND qty <> 0)
       SELECT b.product_id, p.sku, p.name AS product_name, u.name AS uom, b.location_id, loc.name AS location_name, b.outlet_id,
              owner.name AS owner_name, b.lot_id, l.code AS lot_code, l.expiry_date::text AS expiry_date, b.qty::text AS qty,
              CASE WHEN loc.owner_party_id IS NOT NULL THEN 0 WHEN b.lot_id IS NOT NULL THEN l.unit_cost ELSE sv.avg END AS unit_cost,
              round(b.qty * CASE WHEN loc.owner_party_id IS NOT NULL THEN 0 WHEN b.lot_id IS NOT NULL THEN l.unit_cost ELSE sv.avg END, 4)::text AS value
         FROM b
         JOIN product p ON p.id = b.product_id
         JOIN uom u ON u.id = p.uom_id
         JOIN location loc ON loc.id = b.location_id
         LEFT JOIN party owner ON owner.id = loc.owner_party_id
         LEFT JOIN lot l ON l.id = b.lot_id
         LEFT JOIN (SELECT product_id, CASE WHEN qty > 0 THEN round(value / qty, 6) END AS avg FROM stock_value) sv ON sv.product_id = b.product_id
        WHERE loc.kind = 'internal' ${extra.length ? "AND " + extra.join(" AND ") : ""}
        ORDER BY p.name, loc.name, l.expiry_date NULLS LAST, l.code`,
      params,
    );
    return rows.map((r) => {
      if (showCost) return r as StockRow;
      const { unit_cost: _c, value: _v, ...safe } = r;
      return safe as StockRow;
    });
  });
}

/** Total value of the company's own stock per product (client-owned stock excluded). Needs the view_cost permission. */
export async function stockValuation(ctx: Ctx): Promise<{ product_id: string; sku: string; name: string; qty: string; value: string; avg_cost: string | null }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, MOVE, "view_cost", null);
    await assertCan(tx, ctx, catalogue, "inventory.value", "read");
    const { rows } = await tx.query(
      `SELECT v.product_id, p.sku, p.name, v.qty::text AS qty, round(v.value, 4)::text AS value,
              CASE WHEN v.qty > 0 THEN round(v.value / v.qty, 6)::text END AS avg_cost
         FROM stock_value v JOIN product p ON p.id = v.product_id
        WHERE v.qty <> 0 OR v.value <> 0 ORDER BY p.name`,
    );
    return rows;
  });
}

export interface MoveRow extends Move {
  sku: string;
  product_name: string;
  from_name: string;
  to_name: string;
  lot_code: string | null;
  who: string | null;
}

/** Movement history, newest first, limited to the outlets you may see. Costs only for people who may view them. */
export async function listMoves(ctx: Ctx, f: { productId?: string; limit?: number; offset?: number } = {}): Promise<MoveRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MOVE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, MOVE, "read");
    const params: unknown[] = [...scope.params];
    const extra = f.productId ? [`m.product_id = $${params.push(f.productId)}`] : [];
    const showCost = await canActAt(tx, ctx, catalogue, MOVE, "view_cost", null);
    params.push(Math.min(f.limit ?? 50, 200), f.offset ?? 0);
    const { rows } = await tx.query(
      `WITH m AS (SELECT * FROM stock_move WHERE ${scope.sql})
       SELECT m.id, m.outlet_id, m.product_id, m.lot_id, m.from_location_id, m.to_location_id, m.qty::text AS qty, m.unit_cost::text AS unit_cost,
              m.ref_type, m.ref_id, m.reverses_move_id, m.note, m.moved_at, p.sku, p.name AS product_name,
              fl.name AS from_name, tl.name AS to_name, l.code AS lot_code, u.name AS who
         FROM m JOIN product p ON p.id = m.product_id
         JOIN location fl ON fl.id = m.from_location_id JOIN location tl ON tl.id = m.to_location_id
         LEFT JOIN lot l ON l.id = m.lot_id LEFT JOIN app_user u ON u.id = m.created_by
        ${extra.length ? "WHERE " + extra.join(" AND ") : ""}
        ORDER BY m.moved_at DESC, m.id LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    return rows.map((r) => {
      if (showCost) return r as MoveRow;
      const { unit_cost: _c, ...safe } = r;
      return safe as MoveRow;
    });
  });
}

export const listLots = (ctx: Ctx, productId: string) =>
  withTenant(ctx.tenantId, (tx) => listRows<Lot>(tx, ctx, catalogue, LOT, { where: { product_id: productId }, orderBy: "expiry_date", limit: 200 })).then((r) => r.rows);

// ---------------------------------------------------------------- revaluation (landed costs)

/** Company-owned quantity on hand for a product (optionally one batch). */
export async function onHandOwnedTx(tx: Tx, productId: string, lotId: string | null): Promise<string> {
  const r = await tx.query(
    `SELECT COALESCE(sum(b.qty), 0)::text AS q FROM stock_balance b JOIN location l ON l.id = b.location_id
      WHERE b.product_id = $1 AND ($2::uuid IS NULL OR b.lot_id = $2) AND l.kind = 'internal' AND l.owner_party_id IS NULL`,
    [productId, lotId],
  );
  return r.rows[0].q as string;
}

/**
 * Add (or remove) value on stock that is still on hand: the batch's unit cost and the product's stock value move
 * together and a permanent record is kept. Trusted code only; callers book the matching ledger entry.
 */
export async function revalueStockTx(tx: Tx, ctx: Ctx, r: { productId: string; lotId: string | null; amount: string; refType: string; refId: string; note?: string }): Promise<void> {
  await tx.query("SELECT stock_revalue($1,$2,$3,$4::numeric,$5,$6,$7,$8)", [ctx.tenantId, r.productId, r.lotId, r.amount, r.refType, r.refId, r.note ?? null, ctx.userId]);
}

// ---------------------------------------------------------------- reorder points

export interface ReorderRow {
  product_id: string;
  sku: string;
  name: string;
  uom: string;
  min_qty: string;
  reorder_qty: string;
  on_hand: string;
  /** Short by this much to reach the minimum (0 when fine). */
  short_by: string;
}

const reorderInput = z.object({
  productId: z.string().uuid("Choose a product."),
  minQty: z.string().trim().regex(/^\d{1,16}(\.\d{1,4})?$/, "Enter the minimum as a number, like 10 or 2.5."),
  reorderQty: z.string().trim().regex(/^\d{1,16}(\.\d{1,4})?$/, "Enter the order quantity as a number.").default("0"),
});

/** Set (or change) when to reorder a product. Leave the minimum at 0 and it never shows as low. */
export async function setReorderPoint(ctx: Ctx, input: z.input<typeof reorderInput>): Promise<void> {
  const r = reorderInput.safeParse(input);
  if (!r.success) throw new UserError(r.error.issues[0]?.message ?? "Check the details and try again.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "inventory.reorder", "write");
    const p = await tx.query("SELECT 1 FROM product WHERE id = $1 AND kind = 'goods'", [r.data.productId]);
    if (!p.rowCount) throw new UserError("Only products that are stocked (not services) can have a reorder point.");
    await tx.query(
      `INSERT INTO reorder_point (tenant_id, product_id, min_qty, reorder_qty) VALUES ($1,$2,$3,$4)
       ON CONFLICT (tenant_id, product_id) DO UPDATE SET min_qty = EXCLUDED.min_qty, reorder_qty = EXCLUDED.reorder_qty, updated_at = now()`,
      [ctx.tenantId, r.data.productId, r.data.minQty, r.data.reorderQty],
    );
  });
}

export async function removeReorderPoint(ctx: Ctx, productId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "inventory.reorder", "delete");
    await tx.query("DELETE FROM reorder_point WHERE product_id = $1", [productId]);
  });
}

/** Every product with a reorder point, how much is on hand in the places you may see, and what is short. Low ones first. */
export async function reorderReport(ctx: Ctx): Promise<ReorderRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "inventory.reorder", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "inventory.balance", "read");
    const { rows } = await tx.query(
      `SELECT rp.product_id, p.sku, p.name, u.name AS uom, rp.min_qty::text, rp.reorder_qty::text,
              COALESCE(s.qty, 0)::text AS on_hand, greatest(rp.min_qty - COALESCE(s.qty, 0), 0)::text AS short_by
         FROM reorder_point rp
         JOIN product p ON p.id = rp.product_id
         JOIN uom u ON u.id = p.uom_id
         LEFT JOIN (
           SELECT b.product_id, sum(b.qty) AS qty
             FROM (SELECT * FROM stock_balance WHERE ${scope.sql}) b JOIN location l ON l.id = b.location_id AND l.kind = 'internal'
            GROUP BY b.product_id
         ) s ON s.product_id = rp.product_id
        ORDER BY (COALESCE(s.qty, 0) < rp.min_qty) DESC, p.name`,
      scope.params,
    );
    return rows as ReorderRow[];
  });
}


/** Receive several serial-numbered units at once, one per line. All arrive together or none does. */
export async function receiveSerials(ctx: Ctx, input: { productId: string; toLocationId: string; serials: string[]; unitCost?: string }): Promise<{ received: number }> {
  const serials = input.serials.map((x) => x.trim()).filter(Boolean);
  if (!serials.length) throw new UserError("Enter at least one serial number.");
  if (serials.length > 500) throw new UserError("Receive at most 500 serial numbers at a time.");
  if (new Set(serials).size !== serials.length) throw new UserError("A serial number appears twice in the list.");
  return withTenant(ctx.tenantId, async (tx) => {
    const p = await product(tx, ctx, input.productId);
    if (p.tracking !== "serial") throw new UserError("This product doesn't use serial numbers.");
    for (const serial of serials) await receiveStockTx(tx, ctx, { productId: input.productId, toLocationId: input.toLocationId, qty: "1", unitCost: input.unitCost, lotCode: serial });
    return { received: serials.length };
  }).catch(mapStockError);
}

/** Take out the units with these serial numbers (a sale or a repair) from one place. Each must be there. */
export async function issueSerials(ctx: Ctx, input: { productId: string; locationId: string; serials: string[] }): Promise<{ issued: number }> {
  const serials = input.serials.map((x) => x.trim()).filter(Boolean);
  if (!serials.length) throw new UserError("Enter at least one serial number.");
  return withTenant(ctx.tenantId, async (tx) => {
    const p = await product(tx, ctx, input.productId);
    if (p.tracking !== "serial") throw new UserError("This product doesn't use serial numbers.");
    await lockProduct(tx, p.id);
    const from = await internalLocation(tx, ctx, input.locationId, "issuing");
    const to = await virtualLocation(tx, ctx, "customer");
    for (const serial of serials) {
      const lot = (await tx.query("SELECT l.id, l.unit_cost::text AS cost, COALESCE((SELECT qty FROM stock_balance b WHERE b.lot_id = l.id AND b.location_id = $3), 0) AS here FROM lot l WHERE l.product_id = $1 AND l.code = $2 AND l.owner_party_id IS NOT DISTINCT FROM $4", [p.id, serial, from.id, from.owner_party_id])).rows[0];
      if (!lot || Number(lot.here) < 1) throw new UserError(`Serial number ${serial} isn't in ${from.name}.`);
      await recordMove(tx, ctx, { outletId: from.outlet_id, productId: p.id, lotId: lot.id, from, to, qty: "1", unitCost: from.owner_party_id ? "0" : lot.cost, note: `Serial ${serial}` });
    }
    return { issued: serials.length };
  }).catch(mapStockError);
}

/** Parts used up making something: they go from a stock location into the production place (earliest expiry first), at the cost of each batch. */
export function consumeStockTx(tx: Tx, ctx: Ctx, input: Omit<z.input<typeof issueInput>, "toKind" | "toLocationId"> & { toKind: "production" }): Promise<Move[]> {
  return issueStockTx(tx, ctx, { ...input, toKind: "production" });
}

/** Finished goods come into a stock location from the production place, valued at what they cost to make. */
export function produceStockTx(tx: Tx, ctx: Ctx, input: Omit<z.input<typeof receiveInput>, "source">): Promise<Move> {
  return receiveStockTx(tx, ctx, { ...input, source: "production" });
}

export interface LotRow {
  id: string;
  code: string;
  product_id: string;
  product_name: string;
  sku: string;
  uom: string;
  expiry_date: string | null;
  received_on: string;
  on_hand: string;
}

/** Batches with what is left of each, for the Lots / Serial Numbers screen. `onHand` keeps only batches with stock. */
export async function lotsOverview(ctx: Ctx, f: { q?: string; onHand?: boolean; limit?: number } = {}): Promise<LotRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "inventory.balance", "read");
    const scope = await scopedWhere(tx, ctx, catalogue, "inventory.balance", "read");
    const params: unknown[] = [...scope.params];
    const extra: string[] = [];
    if (f.q?.trim()) {
      const p = `$${params.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`)}`;
      extra.push(`(l.code ILIKE ${p} OR p.name ILIKE ${p} OR p.sku ILIKE ${p})`);
    }
    const { rows } = await tx.query(
      `WITH b AS (SELECT lot_id, sum(qty) AS qty FROM stock_balance WHERE ${scope.sql} AND lot_id IS NOT NULL GROUP BY lot_id)
       SELECT l.id, l.code, l.product_id, p.name AS product_name, p.sku, u.name AS uom, l.expiry_date::text AS expiry_date, l.received_on::text AS received_on,
              coalesce(b.qty, 0)::text AS on_hand
         FROM lot l JOIN product p ON p.id = l.product_id JOIN uom u ON u.id = p.uom_id LEFT JOIN b ON b.lot_id = l.id
        WHERE ${f.onHand ? "coalesce(b.qty, 0) > 0" : "true"} ${extra.length ? "AND " + extra.join(" AND ") : ""}
        ORDER BY l.received_on DESC, l.code LIMIT ${Math.min(f.limit ?? 200, 500)}`,
      params,
    );
    return rows as LotRow[];
  });
}

export interface ScanResult {
  kind: "product" | "lot";
  product_id: string;
  sku: string;
  name: string;
  barcode: string | null;
  uom: string;
  lot_code: string | null;
  expiry_date: string | null;
  stock: StockRow[];
  total: string;
}

/**
 * What a scanner read: a product barcode or code, or a batch number. Returns the product (or the batch) with where it is and how much,
 * or null when nothing matches. Matches are exact, ignoring capitals.
 */
export async function scanLookup(ctx: Ctx, rawCode: string): Promise<ScanResult | null> {
  const code = rawCode.trim();
  if (!code) return null;
  const found = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "inventory.balance", "read");
    const p = await tx.query("SELECT p.id, p.sku, p.name, p.barcode, u.name AS uom FROM product p JOIN uom u ON u.id = p.uom_id WHERE lower(p.barcode) = lower($1) OR lower(p.sku) = lower($1) ORDER BY (lower(p.barcode) = lower($1)) DESC LIMIT 1", [code]);
    if (p.rows[0]) return { kind: "product" as const, ...p.rows[0], lot_id: null as string | null, lot_code: null as string | null, expiry_date: null as string | null };
    const l = await tx.query("SELECT p.id, p.sku, p.name, p.barcode, u.name AS uom, l.id AS lot_id, l.code AS lot_code, l.expiry_date::text AS expiry_date FROM lot l JOIN product p ON p.id = l.product_id JOIN uom u ON u.id = p.uom_id WHERE lower(l.code) = lower($1) ORDER BY l.received_on DESC LIMIT 1", [code]);
    return l.rows[0] ? { kind: "lot" as const, ...l.rows[0] } : null;
  });
  if (!found) return null;
  const all = await stockReport(ctx, { productId: found.id });
  const stock = found.lot_id ? all.filter((r) => r.lot_id === found.lot_id) : all;
  const total = await withTenant(ctx.tenantId, async (tx) => (await tx.query("SELECT COALESCE(sum(x::numeric), 0)::text AS t FROM unnest($1::text[]) x", [stock.map((r) => r.qty)])).rows[0].t as string);
  return { kind: found.kind, product_id: found.id, sku: found.sku, name: found.name, barcode: found.barcode, uom: found.uom, lot_code: found.lot_code, expiry_date: found.expiry_date, stock, total };
}

export type MoveAnalysisBy = "product" | "month" | "source" | "location";
export interface MoveAnalysisRow { key: string; label: string; received: string; issued: string; net: string; value_in: string | null; value_out: string | null }

/**
 * Stock coming in (from suppliers, production, customers returning or counts that found more) and going out (to customers, production or counts that found
 * less), added up by product, month, kind of other side, or location. Moves between two internal locations are not counted. `days` limits to recent moves.
 * Value columns (quantity times cost) show only to people who may see costs.
 */
export async function moveAnalysis(ctx: Ctx, f: { by: MoveAnalysisBy; days?: number }): Promise<MoveAnalysisRow[]> {
  const expr = { product: "p.name", month: "to_char(m.moved_at, 'YYYY-MM')", source: "CASE WHEN fl.kind = 'internal' THEN tl.kind ELSE fl.kind END", location: "CASE WHEN fl.kind = 'internal' THEN fl.name ELSE tl.name END" }[f.by];
  if (!expr) throw new UserError("Cannot group by that.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MOVE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, MOVE, "read");
    const params: unknown[] = [...scope.params];
    const recent = f.days ? `AND m.moved_at > now() - make_interval(days => $${params.push(f.days)}::int)` : "";
    const showCost = await canActAt(tx, ctx, catalogue, MOVE, "view_cost", null);
    const { rows } = await tx.query(
      `WITH m AS (SELECT * FROM stock_move WHERE ${scope.sql})
       SELECT ${expr} AS key, ${expr} AS label,
              COALESCE(sum(m.qty) FILTER (WHERE tl.kind = 'internal' AND fl.kind <> 'internal'), 0)::text AS received,
              COALESCE(sum(m.qty) FILTER (WHERE fl.kind = 'internal' AND tl.kind <> 'internal'), 0)::text AS issued,
              (COALESCE(sum(m.qty) FILTER (WHERE tl.kind = 'internal' AND fl.kind <> 'internal'), 0) - COALESCE(sum(m.qty) FILTER (WHERE fl.kind = 'internal' AND tl.kind <> 'internal'), 0))::text AS net,
              COALESCE(sum(round(m.qty * m.unit_cost, 2)) FILTER (WHERE tl.kind = 'internal' AND fl.kind <> 'internal'), 0)::numeric(20,2)::text AS value_in,
              COALESCE(sum(round(m.qty * m.unit_cost, 2)) FILTER (WHERE fl.kind = 'internal' AND tl.kind <> 'internal'), 0)::numeric(20,2)::text AS value_out
         FROM m JOIN product p ON p.id = m.product_id JOIN location fl ON fl.id = m.from_location_id JOIN location tl ON tl.id = m.to_location_id
        WHERE (fl.kind = 'internal') <> (tl.kind = 'internal') ${recent}
        GROUP BY 1 ORDER BY ${f.by === "month" ? "1 DESC" : "sum(m.qty) DESC, 1"}`,
      params,
    );
    return rows.map((r) => (showCost ? r : { ...r, value_in: null, value_out: null })) as MoveAnalysisRow[];
  });
}
