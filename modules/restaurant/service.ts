import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { nextNumber } from "@/platform/data/numbering";
import { check, decimal, quantity, uuid } from "@/platform/data/validate";
import { emit } from "@/platform/events";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, canActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { checkoutTx, type PosOrderView } from "../pos/service";

const TABLE = "restaurant.table";
const FLOOR = "restaurant.floor";
const TAB = "restaurant.tab";
const TICKET = "restaurant.ticket";
const MENU = "restaurant.menu";
const RECIPE = "restaurant.recipe";

export type Station = "kitchen" | "bar";
export interface ChosenOption { id: string; name: string; extra: string }

export interface Table { id: string; outlet_id: string; name: string; seats: number; is_active: boolean; floor_id: string | null; pos_x: number; pos_y: number; width: number; height: number; shape: "square" | "round"; color: number }
export interface Floor { id: string; outlet_id: string; name: string; sequence: number }
export interface Tab {
  id: string; outlet_id: string; table_id: string | null; number: string; status: "open" | "paid" | "void"; guests: number; note: string | null;
  opened_by: string; opened_at: string; closed_at: string | null; pos_order_id: string | null;
}
export interface TabLine {
  id: string; tab_id: string; seq: number; product_id: string; product_name: string; qty: string; unit_price: string; line_total: string;
  modifiers: ChosenOption[]; note: string | null; station: Station; status: "new" | "sent" | "void"; ticket_id: string | null; paid_order_id: string | null;
}
/** `subtotal` is every item on the tab; `due` is what is still to pay (items not yet paid by a part payment). */
export interface TabView extends Tab { table_name: string | null; lines: TabLine[]; subtotal: string; due: string }
export interface TicketView {
  id: string; outlet_id: string; tab_id: string; tab_number: string; table_name: string | null; number: string; station: Station;
  status: "new" | "preparing" | "ready" | "served"; created_at: string;
  lines: { id: string; qty: string; item_name: string; options: string | null; note: string | null; voided: boolean }[];
}

/** What other modules receive when a tab has been paid. */
export interface TabPaidPayload { tab: Tab; order: PosOrderView; /** True when only some items were paid and the tab stays open. */ partial?: boolean; lines: { product_id: string; qty: string; modifiers: ChosenOption[] }[] }

function friendly(err: unknown): never {
  const u = uniqueViolation(err) ?? "";
  if (u.includes("one_open_per_table")) throw new UserError("That table already has an open tab.");
  if (u.includes("outlet_id_name")) throw new UserError("A table with that name already exists in this outlet.");
  if (u.includes("modifier_group") && u.includes("name")) throw new UserError("A choice group with that name already exists.");
  if (u.includes("group_id_name")) throw new UserError("That group already has an option with that name.");
  throw err;
}

const sql = async (tx: Tx, expr: string, params: unknown[]): Promise<string> => (await tx.query(`SELECT (${expr})::text AS v`, params)).rows[0].v as string;

// ---------------------------------------------------------------- tables

export async function createTable(ctx: Ctx, input: { outletId: string; name: string; seats?: number | string; floorId?: string | null }): Promise<Table> {
  const d = check(z.object({ outletId: uuid("Choose the outlet."), name: z.string().trim().min(1, "Enter a name.").max(40), seats: z.coerce.number().int().min(1, "Seats must be at least 1.").max(100).default(2), floorId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)).or(z.null().transform(() => undefined)) }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    // A new table goes in the first free spot of a grid, so it never lands on top of another one.
    const taken = (await tx.query("SELECT pos_x, pos_y FROM rest_table WHERE outlet_id = $1 AND floor_id IS NOT DISTINCT FROM $2::uuid AND is_active", [d.outletId, d.floorId ?? null])).rows as { pos_x: number; pos_y: number }[];
    let n = 0, x = 20, y = 20;
    for (; n < 200; n++) { x = 20 + (n % 6) * 130; y = 20 + Math.floor(n / 6) * 130; if (!taken.some((p) => Math.abs(p.pos_x - x) < 100 && Math.abs(p.pos_y - y) < 100)) break; }
    return insertRow<Table>(tx, ctx, catalogue, TABLE, { outlet_id: d.outletId, name: d.name, seats: d.seats, floor_id: d.floorId ?? null, pos_x: x, pos_y: y });
  }).catch(friendly);
}

const tableEdit = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(40).optional(),
  seats: z.coerce.number().int().min(1, "Seats must be at least 1.").max(100).optional(),
  floorId: z.string().uuid().nullable().optional(),
  posX: z.coerce.number().int().min(0).max(4000).optional(),
  posY: z.coerce.number().int().min(0).max(4000).optional(),
  width: z.coerce.number().int().min(50).max(400).optional(),
  height: z.coerce.number().int().min(50).max(400).optional(),
  shape: z.enum(["square", "round"]).optional(),
  color: z.coerce.number().int().min(0).max(5).optional(),
});
/** Change what a table is called, how many it seats, and how it looks on the floor. */
export async function updateTable(ctx: Ctx, id: string, raw: z.input<typeof tableEdit>): Promise<Table> {
  const d = check(tableEdit, raw, UserError);
  const v: Record<string, unknown> = {};
  const set = (k: string, x: unknown) => { if (x !== undefined) v[k] = x; };
  set("name", d.name); set("seats", d.seats); set("floor_id", d.floorId); set("pos_x", d.posX); set("pos_y", d.posY); set("width", d.width); set("height", d.height); set("shape", d.shape); set("color", d.color);
  return withTenant(ctx.tenantId, (tx) => updateRow<Table>(tx, ctx, catalogue, TABLE, id, v)).catch(friendly);
}
/** Save where several tables were dragged to, in one go. */
export async function saveLayout(ctx: Ctx, items: { id: string; x: number; y: number; w?: number; h?: number }[]): Promise<void> {
  const list = check(z.array(z.object({ id: z.string().uuid(), x: z.coerce.number().int().min(0).max(4000), y: z.coerce.number().int().min(0).max(4000), w: z.coerce.number().int().min(50).max(400).optional(), h: z.coerce.number().int().min(50).max(400).optional() })).max(300), items, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    for (const i of list) await updateRow(tx, ctx, catalogue, TABLE, i.id, { pos_x: i.x, pos_y: i.y, ...(i.w ? { width: i.w } : {}), ...(i.h ? { height: i.h } : {}) });
  }).catch(friendly);
}
/** A table with history can't be deleted, so taking one away just stops using it. */
export async function archiveTable(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    if ((await tx.query("SELECT 1 FROM rest_tab WHERE table_id = $1 AND status = 'open'", [id])).rowCount) throw new UserError("Close the tab on this table first.");
    await updateRow(tx, ctx, catalogue, TABLE, id, { is_active: false });
  }).catch(friendly);
}

export async function listFloors(ctx: Ctx): Promise<Floor[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, FLOOR, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, FLOOR, "read");
    return (await tx.query(`SELECT * FROM rest_floor WHERE ${scope.sql} ORDER BY sequence, name`, scope.params)).rows as Floor[];
  });
}
export async function saveFloor(ctx: Ctx, input: { id?: string; outletId?: string; name: string }): Promise<Floor> {
  const d = check(z.object({ id: z.string().uuid().optional(), outletId: z.string().uuid().optional(), name: z.string().trim().min(1, "Enter a name.").max(40) }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    if (d.id) return updateRow<Floor>(tx, ctx, catalogue, FLOOR, d.id, { name: d.name });
    if (!d.outletId) throw new UserError("Choose the outlet.");
    return insertRow<Floor>(tx, ctx, catalogue, FLOOR, { outlet_id: d.outletId, name: d.name, sequence: ((await tx.query("SELECT COALESCE(max(sequence), 0) + 1 AS n FROM rest_floor WHERE outlet_id = $1", [d.outletId])).rows[0].n as number) });
  }).catch(friendly);
}
export const deleteFloor = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, FLOOR, id)).catch(friendly);

export interface TableRow extends Table { tab_id: string | null; tab_number: string | null; opened_at: string | null; guests: number | null }

/** The floor: every table with the tab open on it, if any. */
export async function listTables(ctx: Ctx): Promise<TableRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TABLE, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TABLE, "read");
    const r = await tx.query(
      `SELECT t.*, b.id AS tab_id, b.number AS tab_number, b.opened_at::text AS opened_at, b.guests
         FROM (SELECT * FROM rest_table WHERE ${scope.sql}) t LEFT JOIN rest_tab b ON b.table_id = t.id AND b.status = 'open'
        WHERE t.is_active ORDER BY t.name`,
      scope.params,
    );
    return r.rows;
  });
}

// ---------------------------------------------------------------- menu setup: stations, modifiers, recipes

export async function setStation(ctx: Ctx, productId: string, station: Station): Promise<void> {
  const d = check(z.object({ productId: uuid(), station: z.enum(["kitchen", "bar"]) }), { productId, station }, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "write");
    await tx.query("INSERT INTO rest_item (tenant_id, product_id, station) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, product_id) DO UPDATE SET station = EXCLUDED.station", [ctx.tenantId, d.productId, d.station]);
  });
}

export async function createModifierGroup(ctx: Ctx, input: { name: string; minSelect?: number | string; maxSelect?: number | string }): Promise<{ id: string }> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").max(60), minSelect: z.coerce.number().int().min(0).default(0), maxSelect: z.coerce.number().int().min(1, "Allow at least one choice.").default(1) }), input, UserError);
  if (d.minSelect > d.maxSelect) throw new UserError("The minimum can't be more than the maximum.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "create");
    const r = await tx.query("INSERT INTO rest_modifier_group (tenant_id, name, min_select, max_select) VALUES ($1,$2,$3,$4) RETURNING id", [ctx.tenantId, d.name, d.minSelect, d.maxSelect]);
    return { id: r.rows[0].id as string };
  }).catch(friendly);
}

export async function addModifier(ctx: Ctx, input: { groupId: string; name: string; extraPrice?: string; ingredients?: { productId: string; qty: string }[] }): Promise<{ id: string }> {
  const d = check(z.object({
    groupId: uuid(), name: z.string().trim().min(1, "Enter a name.").max(60),
    extraPrice: decimal({ int: 16, frac: 2, message: "Enter an extra price like 0.50." }).default("0"),
    ingredients: z.array(z.object({ productId: uuid(), qty: quantity })).max(20).default([]),
  }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "create");
    const m = await tx.query("INSERT INTO rest_modifier (tenant_id, group_id, name, extra_price) VALUES ($1,$2,$3,$4) RETURNING id", [ctx.tenantId, d.groupId, d.name, d.extraPrice]);
    for (const i of d.ingredients) await tx.query("INSERT INTO rest_modifier_ingredient (tenant_id, modifier_id, product_id, qty) VALUES ($1,$2,$3,$4)", [ctx.tenantId, m.rows[0].id, i.productId, i.qty]);
    return { id: m.rows[0].id as string };
  }).catch(friendly);
}

export async function attachGroup(ctx: Ctx, productId: string, groupId: string, on = true): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "write");
    if (on) await tx.query("INSERT INTO rest_product_group (tenant_id, product_id, group_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [ctx.tenantId, productId, groupId]);
    else await tx.query("DELETE FROM rest_product_group WHERE product_id = $1 AND group_id = $2", [productId, groupId]);
  });
}

export interface GroupView { id: string; name: string; min_select: number; max_select: number; options: { id: string; name: string; extra_price: string; is_active: boolean }[]; products: number }

export async function listModifierGroups(ctx: Ctx): Promise<GroupView[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "read");
    const r = await tx.query(
      `SELECT g.id, g.name, g.min_select, g.max_select,
              COALESCE((SELECT json_agg(json_build_object('id', m.id, 'name', m.name, 'extra_price', m.extra_price::text, 'is_active', m.is_active) ORDER BY m.name) FROM rest_modifier m WHERE m.group_id = g.id), '[]') AS options,
              (SELECT count(*)::int FROM rest_product_group pg WHERE pg.group_id = g.id) AS products
         FROM rest_modifier_group g ORDER BY g.name`,
    );
    return r.rows;
  });
}

const recipeInput = z.object({
  productId: uuid("Choose the menu item."),
  yieldQty: quantity.default("1"),
  lines: z.array(z.object({ productId: uuid("Choose an ingredient."), qty: quantity })).min(1, "Add at least one ingredient.").max(60),
});

/** Set what one serving of a menu item uses. Menu items are service products (they are made, not stocked); ingredients are stocked goods. */
export async function saveRecipe(ctx: Ctx, raw: z.input<typeof recipeInput>): Promise<{ id: string }> {
  const d = check(recipeInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RECIPE, "write");
    const ids = [d.productId, ...d.lines.map((l) => l.productId)];
    const kinds = new Map((await tx.query("SELECT id, kind, name FROM product WHERE id = ANY($1::uuid[])", [ids])).rows.map((r) => [r.id as string, r as { kind: string; name: string }]));
    const item = kinds.get(d.productId);
    if (!item) throw new UserError("That menu item doesn't exist.");
    if (item.kind !== "service") throw new UserError(`${item.name} must be a Service product: menu items are made to order, and stock is used through the recipe.`);
    for (const l of d.lines) {
      const k = kinds.get(l.productId);
      if (!k) throw new UserError("One of the ingredients doesn't exist.");
      if (k.kind !== "goods") throw new UserError(`${k.name} is a service, not a stocked ingredient.`);
    }
    if (new Set(d.lines.map((l) => l.productId)).size !== d.lines.length) throw new UserError("An ingredient is listed twice. Combine its quantities.");
    const r = await tx.query("INSERT INTO rest_recipe (tenant_id, product_id, yield_qty) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, product_id) DO UPDATE SET yield_qty = EXCLUDED.yield_qty RETURNING id", [ctx.tenantId, d.productId, d.yieldQty]);
    await tx.query("DELETE FROM rest_recipe_line WHERE recipe_id = $1", [r.rows[0].id]);
    for (const l of d.lines) await tx.query("INSERT INTO rest_recipe_line (tenant_id, recipe_id, product_id, qty) VALUES ($1,$2,$3,$4)", [ctx.tenantId, r.rows[0].id, l.productId, l.qty]);
    return { id: r.rows[0].id as string };
  });
}

export interface RecipeRow { id: string; product_id: string; product_name: string; sale_price: string; yield_qty: string; cost_per_serving: string; margin: string; lines: { product_id: string; name: string; qty: string; uom: string }[] }

/** Recipes with what a serving costs (ingredient costs) and what is left of the price. */
export async function listRecipes(ctx: Ctx): Promise<RecipeRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, RECIPE, "read");
    const r = await tx.query(
      `SELECT r.id, r.product_id, p.name AS product_name, p.sale_price::text AS sale_price, r.yield_qty::text AS yield_qty,
              round(COALESCE((SELECT sum(l.qty * i.cost) FROM rest_recipe_line l JOIN product i ON i.id = l.product_id WHERE l.recipe_id = r.id), 0) / r.yield_qty, 2)::text AS cost_per_serving,
              (p.sale_price - round(COALESCE((SELECT sum(l.qty * i.cost) FROM rest_recipe_line l JOIN product i ON i.id = l.product_id WHERE l.recipe_id = r.id), 0) / r.yield_qty, 2))::numeric(20, 2)::text AS margin,
              COALESCE((SELECT json_agg(json_build_object('product_id', i.id, 'name', i.name, 'qty', l.qty::text, 'uom', u.name) ORDER BY i.name) FROM rest_recipe_line l JOIN product i ON i.id = l.product_id JOIN uom u ON u.id = i.uom_id WHERE l.recipe_id = r.id), '[]') AS lines
         FROM rest_recipe r JOIN product p ON p.id = r.product_id ORDER BY p.name`,
    );
    return r.rows;
  });
}

export interface MenuItem { id: string; name: string; sku: string; price: string; station: Station; groups: { id: string; name: string; min: number; max: number; options: { id: string; name: string; extra: string }[] }[] }

/** Everything a waiter can order, with the choices each item offers. */
export async function menu(ctx: Ctx): Promise<MenuItem[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "read");
    const r = await tx.query(
      `SELECT p.id, p.name, p.sku, p.sale_price::text AS price, COALESCE(i.station, 'kitchen') AS station,
              COALESCE((SELECT json_agg(json_build_object('id', g.id, 'name', g.name, 'min', g.min_select, 'max', g.max_select,
                         'options', (SELECT COALESCE(json_agg(json_build_object('id', m.id, 'name', m.name, 'extra', m.extra_price::text) ORDER BY m.name), '[]') FROM rest_modifier m WHERE m.group_id = g.id AND m.is_active)) ORDER BY g.name)
                          FROM rest_product_group pg JOIN rest_modifier_group g ON g.id = pg.group_id WHERE pg.product_id = p.id), '[]') AS groups
         FROM product p LEFT JOIN rest_item i ON i.product_id = p.id WHERE p.is_active ORDER BY p.name LIMIT 500`,
    );
    return r.rows;
  });
}

// ---------------------------------------------------------------- tabs

async function tabFor(tx: Tx, ctx: Ctx, id: string, write = true): Promise<Tab> {
  const t = await getRow<Tab>(tx, ctx, catalogue, TAB, id);
  if (write) await assertCanActAt(tx, ctx, catalogue, TAB, "write", t.outlet_id);
  return t;
}
const openTabFor = async (tx: Tx, ctx: Ctx, id: string): Promise<Tab> => {
  const t = await tabFor(tx, ctx, id);
  if (t.status !== "open") throw new UserError(t.status === "paid" ? "That tab is already paid." : "That tab was voided.");
  return t;
};

/** Start a tab for a table, or for a takeaway customer when no table is given. */
export async function openTab(ctx: Ctx, input: { outletId: string; tableId?: string; guests?: number | string; note?: string }): Promise<Tab> {
  const d = check(z.object({ outletId: uuid("Choose the outlet."), tableId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)), guests: z.coerce.number().int().min(0).max(500).default(1), note: z.string().trim().max(300).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    if (d.tableId) {
      const t = await getRow<Table>(tx, ctx, catalogue, TABLE, d.tableId);
      if (t.outlet_id !== d.outletId) throw new UserError("That table is in another outlet.");
      if (!t.is_active) throw new UserError("That table isn't in use.");
    }
    const number = await nextNumber(tx, ctx.tenantId, "rest.tab", "T");
    return insertRow<Tab>(tx, ctx, catalogue, TAB, { outlet_id: d.outletId, table_id: d.tableId ?? null, number, guests: d.guests, note: d.note ?? null, opened_by: ctx.userId });
  }).catch(friendly);
}

export async function getTab(ctx: Ctx, id: string): Promise<TabView> {
  return withTenant(ctx.tenantId, (tx) => tabViewTx(tx, ctx, id));
}

async function tabViewTx(tx: Tx, ctx: Ctx, id: string): Promise<TabView> {
  const t = await tabFor(tx, ctx, id, false);
  const table = t.table_id ? (await tx.query("SELECT name FROM rest_table WHERE id = $1", [t.table_id])).rows[0]?.name ?? null : null;
  const lines = (
    await tx.query(
      `SELECT l.id, l.tab_id, l.seq, l.product_id, p.name AS product_name, l.qty::text AS qty, l.unit_price::text AS unit_price, round(l.qty * l.unit_price, 2)::text AS line_total,
              l.modifiers, l.note, l.station, l.status, l.ticket_id, l.paid_order_id
         FROM rest_tab_line l JOIN product p ON p.id = l.product_id WHERE l.tab_id = $1 ORDER BY l.seq`,
      [id],
    )
  ).rows as TabLine[];
  const sub = (await tx.query("SELECT COALESCE(sum(round(qty * unit_price, 2)), 0)::numeric(20, 2)::text AS s FROM rest_tab_line WHERE tab_id = $1 AND status <> 'void'", [id])).rows[0].s as string;
  const due = (await tx.query("SELECT COALESCE(sum(round(qty * unit_price, 2)), 0)::numeric(20, 2)::text AS s FROM rest_tab_line WHERE tab_id = $1 AND status <> 'void' AND paid_order_id IS NULL", [id])).rows[0].s as string;
  return { ...t, table_name: table, lines, subtotal: sub, due };
}

/** Tabs open right now (one per table, plus takeaways). */
export async function listOpenTabs(ctx: Ctx): Promise<(Tab & { table_name: string | null; lines: number; subtotal: string })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TAB, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TAB, "read");
    const r = await tx.query(
      `SELECT b.*, b.opened_at::text AS opened_at, t.name AS table_name,
              (SELECT count(*)::int FROM rest_tab_line l WHERE l.tab_id = b.id AND l.status <> 'void') AS lines,
              (SELECT COALESCE(sum(round(l.qty * l.unit_price, 2)), 0)::numeric(20, 2)::text FROM rest_tab_line l WHERE l.tab_id = b.id AND l.status <> 'void') AS subtotal
         FROM (SELECT * FROM rest_tab WHERE ${scope.sql}) b LEFT JOIN rest_table t ON t.id = b.table_id WHERE b.status = 'open' ORDER BY b.opened_at`,
      scope.params,
    );
    return r.rows;
  });
}

const addLineInput = z.object({
  tabId: uuid("Open a tab first."),
  productId: uuid("Choose an item."),
  qty: quantity.default("1"),
  modifierIds: z.array(z.string().uuid()).max(30).default([]),
  note: z.string().trim().max(200).optional(),
});

/** Add an item to a tab with its chosen options; the price is the item's price plus the options' extras. */
export async function addLine(ctx: Ctx, raw: z.input<typeof addLineInput>): Promise<TabLine> {
  const d = check(addLineInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await openTabFor(tx, ctx, d.tabId);
    const p = (await tx.query("SELECT p.id, p.name, p.sale_price::text AS price, p.is_active, COALESCE(i.station, 'kitchen') AS station FROM product p LEFT JOIN rest_item i ON i.product_id = p.id WHERE p.id = $1", [d.productId])).rows[0];
    if (!p || !p.is_active) throw new UserError("That item isn't on the menu.");
    const groups = (await tx.query("SELECT g.id, g.name, g.min_select, g.max_select FROM rest_product_group pg JOIN rest_modifier_group g ON g.id = pg.group_id WHERE pg.product_id = $1", [d.productId])).rows;
    const chosen = d.modifierIds.length
      ? (await tx.query("SELECT m.id, m.name, m.group_id, m.extra_price::text AS extra FROM rest_modifier m WHERE m.id = ANY($1::uuid[]) AND m.is_active ORDER BY m.name", [d.modifierIds])).rows
      : [];
    if (chosen.length !== new Set(d.modifierIds).size) throw new UserError("One of the choices isn't available.");
    for (const m of chosen) if (!groups.some((g) => g.id === m.group_id)) throw new UserError(`${m.name} isn't offered with ${p.name}.`);
    for (const g of groups) {
      const n = chosen.filter((m) => m.group_id === g.id).length;
      if (n < g.min_select) throw new UserError(`Choose ${g.min_select === 1 ? "one" : g.min_select} for ${g.name}.`);
      if (n > g.max_select) throw new UserError(`${g.name} allows at most ${g.max_select}.`);
    }
    const extras = (await tx.query("SELECT COALESCE(sum(e::numeric), 0)::text AS v FROM unnest($1::text[]) e", [chosen.map((m) => m.extra)])).rows[0].v as string;
    const price = await sql(tx, "$1::numeric + $2::numeric", [p.price, extras]);
    const seq = (await tx.query("SELECT COALESCE(max(seq), 0) + 1 AS n FROM rest_tab_line WHERE tab_id = $1", [d.tabId])).rows[0].n as number;
    const options: ChosenOption[] = chosen.map((m) => ({ id: m.id, name: m.name, extra: m.extra }));
    const r = await tx.query(
      "INSERT INTO rest_tab_line (tenant_id, tab_id, seq, product_id, qty, unit_price, modifiers, note, station) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id",
      [ctx.tenantId, d.tabId, seq, d.productId, d.qty, price, JSON.stringify(options), d.note ?? null, p.station],
    );
    return (await tabViewTx(tx, ctx, d.tabId)).lines.find((l) => l.id === r.rows[0].id)!;
  }).catch(friendly);
}

/** A part-paid tab whose unpaid items were all removed has nothing left to pay: it closes as paid. */
async function closeIfSettledTx(tx: Tx, tabId: string): Promise<void> {
  const r = (await tx.query(
    `SELECT (SELECT count(*) FROM rest_tab_line WHERE tab_id = $1 AND status <> 'void' AND paid_order_id IS NULL)::int AS unpaid,
            (SELECT paid_order_id FROM rest_tab_line WHERE tab_id = $1 AND paid_order_id IS NOT NULL ORDER BY seq DESC LIMIT 1) AS last_order`,
    [tabId],
  )).rows[0];
  if (r.unpaid === 0 && r.last_order) {
    await tx.query("UPDATE rest_tab SET status = 'paid', closed_at = now(), pos_order_id = $2 WHERE id = $1 AND status = 'open'", [tabId, r.last_order]);
    await tx.query("UPDATE rest_ticket SET status = 'served' WHERE tab_id = $1 AND status <> 'served'", [tabId]);
  }
}

/** Change the quantity of a line that hasn't gone to the kitchen yet. */
export async function setLineQty(ctx: Ctx, lineId: string, qty: string): Promise<void> {
  const q = check(z.string().refine((v) => Number(v) >= 0 && /^\d{1,17}(\.\d{1,6})?$/.test(v), "Enter a quantity."), qty, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    const l = (await tx.query("SELECT id, tab_id, status FROM rest_tab_line WHERE id = $1", [lineId])).rows[0];
    if (!l) throw new UserError("That line doesn't exist.");
    await openTabFor(tx, ctx, l.tab_id);
    if (l.status !== "new") throw new UserError("That item is already with the kitchen. Void it instead.");
    if (Number(q) === 0) {
      await tx.query("DELETE FROM rest_tab_line WHERE id = $1", [lineId]);
      await closeIfSettledTx(tx, l.tab_id);
    } else await tx.query("UPDATE rest_tab_line SET qty = $2 WHERE id = $1", [lineId, q]);
  });
}

/** Void an item. Before it is sent that is free; after, a manager must do it and the kitchen's ticket is marked. */
export async function voidLine(ctx: Ctx, lineId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const l = (await tx.query("SELECT id, tab_id, status FROM rest_tab_line WHERE id = $1", [lineId])).rows[0];
    if (!l) throw new UserError("That line doesn't exist.");
    const tab = await openTabFor(tx, ctx, l.tab_id);
    if (l.status === "void") return;
    if ((await tx.query("SELECT 1 FROM rest_tab_line WHERE id = $1 AND paid_order_id IS NOT NULL", [lineId])).rowCount) throw new UserError("That item is already paid. Refund it from the sale instead.");
    if (l.status === "sent" && !(await canActAt(tx, ctx, catalogue, TAB, "void_sent", tab.outlet_id))) throw new UserError("Only a manager can void an item the kitchen already has.");
    if (l.status === "new") await tx.query("DELETE FROM rest_tab_line WHERE id = $1", [lineId]);
    else {
      await tx.query("UPDATE rest_tab_line SET status = 'void', voided_by = $2 WHERE id = $1", [lineId, ctx.userId]);
      await tx.query("UPDATE rest_ticket_line SET voided = true WHERE tab_line_id = $1", [lineId]);
    }
    await closeIfSettledTx(tx, l.tab_id);
  });
}

/** Send what is new on the tab to the kitchen and bar: one ticket per station. */
export async function sendToKitchen(ctx: Ctx, tabId: string): Promise<{ number: string; station: Station }[]> {
  return withTenant(ctx.tenantId, (tx) => sendTx(tx, ctx, tabId));
}

async function sendTx(tx: Tx, ctx: Ctx, tabId: string): Promise<{ number: string; station: Station }[]> {
  const tab = await openTabFor(tx, ctx, tabId);
  const fresh = (await tx.query("SELECT l.id, l.qty::text AS qty, l.modifiers, l.note, l.station, p.name FROM rest_tab_line l JOIN product p ON p.id = l.product_id WHERE l.tab_id = $1 AND l.status = 'new' ORDER BY l.seq", [tabId])).rows;
  if (!fresh.length) throw new UserError("There is nothing new to send.");
  const made: { number: string; station: Station }[] = [];
  for (const station of ["kitchen", "bar"] as Station[]) {
    const lines = fresh.filter((l) => l.station === station);
    if (!lines.length) continue;
    const number = await nextNumber(tx, ctx.tenantId, "rest.ticket", "K");
    const tk = (await tx.query("INSERT INTO rest_ticket (tenant_id, outlet_id, tab_id, number, station) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.tenantId, tab.outlet_id, tabId, number, station])).rows[0];
    for (const l of lines) {
      const opts = (l.modifiers as ChosenOption[]).map((m) => m.name).join(", ");
      await tx.query("INSERT INTO rest_ticket_line (tenant_id, ticket_id, tab_line_id, qty, item_name, options, note) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ctx.tenantId, tk.id, l.id, l.qty, l.name, opts || null, l.note]);
      await tx.query("UPDATE rest_tab_line SET status = 'sent', ticket_id = $2 WHERE id = $1", [l.id, tk.id]);
    }
    made.push({ number, station });
  }
  return made;
}

export async function moveTab(ctx: Ctx, tabId: string, tableId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const tab = await openTabFor(tx, ctx, tabId);
    const t = await getRow<Table>(tx, ctx, catalogue, TABLE, tableId);
    if (t.outlet_id !== tab.outlet_id) throw new UserError("That table is in another outlet.");
    await tx.query("UPDATE rest_tab SET table_id = $2 WHERE id = $1", [tabId, tableId]);
  }).catch(friendly);
}

export async function voidTab(ctx: Ctx, tabId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const tab = await openTabFor(tx, ctx, tabId);
    if ((await tx.query("SELECT 1 FROM rest_tab_line WHERE tab_id = $1 AND paid_order_id IS NOT NULL", [tabId])).rowCount) throw new UserError("Part of this tab is already paid. Void the unpaid items one by one instead.");
    const sent = (await tx.query("SELECT count(*)::int AS n FROM rest_tab_line WHERE tab_id = $1 AND status = 'sent'", [tabId])).rows[0].n as number;
    if (sent > 0 && !(await canActAt(tx, ctx, catalogue, TAB, "void_sent", tab.outlet_id))) throw new UserError("Only a manager can cancel a tab the kitchen already has items for.");
    await tx.query("UPDATE rest_tab_line SET status = 'void', voided_by = $2 WHERE tab_id = $1 AND status <> 'void'", [tabId, ctx.userId]);
    await tx.query("UPDATE rest_ticket_line SET voided = true WHERE tab_line_id IN (SELECT id FROM rest_tab_line WHERE tab_id = $1)", [tabId]);
    await tx.query("UPDATE rest_ticket SET status = 'served' WHERE tab_id = $1 AND status <> 'served'", [tabId]);
    await tx.query("UPDATE rest_tab SET status = 'void', closed_at = now() WHERE id = $1", [tabId]);
  });
}

// ---------------------------------------------------------------- kitchen

const NEXT: Record<string, string> = { new: "preparing", preparing: "ready", ready: "served" };

/** Put a ticket in any of the three columns: forwards, or back a step when it was moved by mistake. Serving a ticket is a separate step. */
export async function setTicketStatus(ctx: Ctx, ticketId: string, status: "new" | "preparing" | "ready"): Promise<{ status: string }> {
  if (!["new", "preparing", "ready"].includes(status)) throw new UserError("Choose a column.");
  return withTenant(ctx.tenantId, async (tx) => {
    const k = await getRow<{ id: string; outlet_id: string; status: string }>(tx, ctx, catalogue, TICKET, ticketId);
    await assertCanActAt(tx, ctx, catalogue, TICKET, "write", k.outlet_id);
    if (k.status === "served") throw new UserError("That ticket is already served.");
    if (k.status === status) return { status };
    await tx.query("UPDATE rest_ticket SET status = $2, ready_at = CASE WHEN $2 = 'ready' THEN now() ELSE NULL END WHERE id = $1", [ticketId, status]);
    return { status };
  });
}

export async function listTickets(ctx: Ctx, f: { station?: Station } = {}): Promise<TicketView[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TICKET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, TICKET, "read");
    const params = [...scope.params];
    const extra = f.station ? ` AND k.station = $${params.push(f.station)}` : "";
    const r = await tx.query(
      `SELECT k.id, k.outlet_id, k.tab_id, b.number AS tab_number, t.name AS table_name, k.number, k.station, k.status, k.created_at::text AS created_at,
              COALESCE((SELECT json_agg(json_build_object('id', l.id, 'qty', l.qty::text, 'item_name', l.item_name, 'options', l.options, 'note', l.note, 'voided', l.voided) ORDER BY l.item_name) FROM rest_ticket_line l WHERE l.ticket_id = k.id), '[]') AS lines
         FROM (SELECT * FROM rest_ticket WHERE ${scope.sql}) k JOIN rest_tab b ON b.id = k.tab_id LEFT JOIN rest_table t ON t.id = b.table_id
        WHERE k.status <> 'served'${extra} ORDER BY k.created_at`,
      params,
    );
    return r.rows;
  });
}

/** Move a ticket along: new, preparing, ready, served. Each step is one tap on the kitchen screen. */
export async function advanceTicket(ctx: Ctx, ticketId: string): Promise<{ status: string }> {
  return withTenant(ctx.tenantId, async (tx) => {
    const k = await getRow<{ id: string; outlet_id: string; status: string }>(tx, ctx, catalogue, TICKET, ticketId);
    await assertCanActAt(tx, ctx, catalogue, TICKET, "write", k.outlet_id);
    const to = NEXT[k.status];
    if (!to) throw new UserError("That ticket is already served.");
    await tx.query("UPDATE rest_ticket SET status = $2, ready_at = CASE WHEN $2 = 'ready' THEN now() ELSE ready_at END WHERE id = $1", [ticketId, to]);
    return { status: to };
  });
}

// ---------------------------------------------------------------- paying

const payInput = z.object({
  tabId: uuid("Choose a tab."),
  sessionId: uuid("Open a shift first."),
  customerId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  /** Pay only these items (split the bill); the rest stay open on the tab. Left out: everything still unpaid. */
  lineIds: z.array(z.string().uuid()).max(200).optional(),
  payments: z.array(z.object({ method: z.enum(["cash", "card", "mobile", "other"]), amount: decimal({ int: 16, frac: 2, message: "Enter an amount." }), reference: z.string().max(80).optional() })).min(1, "Take a payment.").max(8),
});

/**
 * Take payment for a tab through the till. Anything not yet sent goes to the kitchen first. The tab closes in the
 * same transaction as the sale, so a tab is never both paid and open. Ingredient use follows via the event.
 */
export async function payTab(ctx: Ctx, raw: z.input<typeof payInput>): Promise<PosOrderView> {
  const d = check(payInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const tab = await openTabFor(tx, ctx, d.tabId);
    const session = (await tx.query("SELECT outlet_id FROM pos_session WHERE id = $1", [d.sessionId])).rows[0];
    if (session && session.outlet_id !== tab.outlet_id) throw new UserError("Open the shift at the same outlet as this tab.");
    const unsent = (await tx.query("SELECT count(*)::int AS n FROM rest_tab_line WHERE tab_id = $1 AND status = 'new'", [d.tabId])).rows[0].n as number;
    if (unsent > 0) await sendTx(tx, ctx, d.tabId);
    const lines = (await tx.query("SELECT l.id, l.product_id, l.qty::text AS qty, l.unit_price::text AS unit_price, l.modifiers, l.note FROM rest_tab_line l WHERE l.tab_id = $1 AND l.status = 'sent' AND l.paid_order_id IS NULL AND ($2::uuid[] IS NULL OR l.id = ANY($2::uuid[])) ORDER BY l.seq", [d.tabId, d.lineIds ?? null])).rows;
    if (d.lineIds && lines.length !== new Set(d.lineIds).size) throw new UserError("Some of the chosen items are already paid or are not on this tab.");
    if (!lines.length) throw new UserError("The tab is empty. Void it instead.");
    const charge = await serviceChargeTx(tx);
    const items = lines.map((l) => ({ productId: l.product_id as string, qty: l.qty as string, unitPrice: l.unit_price as string, discountPct: "0", description: [(l.modifiers as ChosenOption[]).map((m) => m.name).join(", "), l.note].filter(Boolean).join(" · ") || undefined }));
    // The service charge is its own line: a share of what is being paid now (not of the whole tab), so each part payment carries its own share.
    if (Number(charge.pct) > 0 && charge.product_id) {
      const amount = (await tx.query("SELECT round(COALESCE(sum(round(q::numeric * u::numeric, 2)), 0) * $3::numeric / 100, 2)::text AS c FROM unnest($1::text[], $2::text[]) AS x(q, u)", [items.map((l) => l.qty), items.map((l) => l.unitPrice), charge.pct])).rows[0].c as string;
      if (Number(amount) > 0) items.push({ productId: charge.product_id, qty: "1", unitPrice: amount, discountPct: "0", description: `Service charge ${Number(charge.pct)}%` });
    }
    const order = await checkoutTx(
      tx,
      ctx,
      {
        sessionId: d.sessionId,
        customerId: d.customerId,
        note: tab.number,
        lines: items,
        payments: d.payments,
      },
      { trustedPrices: true },
    );
    await tx.query("UPDATE rest_tab_line SET paid_order_id = $2 WHERE id = ANY($1::uuid[])", [lines.map((l) => l.id), order.id]);
    // The tab closes with the last payment; until then it stays open with what is left.
    const left = (await tx.query("SELECT count(*)::int AS n FROM rest_tab_line WHERE tab_id = $1 AND status <> 'void' AND paid_order_id IS NULL", [d.tabId])).rows[0].n as number;
    if (left === 0) {
      await tx.query("UPDATE rest_tab SET status = 'paid', closed_at = now(), pos_order_id = $2 WHERE id = $1", [d.tabId, order.id]);
      await tx.query("UPDATE rest_ticket SET status = 'served' WHERE tab_id = $1 AND status = 'ready'", [d.tabId]);
    } else await tx.query("UPDATE rest_tab SET pos_order_id = $2 WHERE id = $1", [d.tabId, order.id]);
    const paid = await tabFor(tx, ctx, d.tabId, false);
    await emit<TabPaidPayload>(tx, ctx, "rest.tab.paid", { tab: paid, order, partial: left > 0, lines: lines.map((l) => ({ product_id: l.product_id, qty: l.qty, modifiers: l.modifiers })) });
    return order;
  }).catch(friendly);
}

// ---------------------------------------------------------------- service charge

export interface ServiceCharge { pct: string; product_id: string | null; product_name: string | null }

/** The share added to every bill and the service product it is booked to. A share of zero (or no product) means no service charge. */
export async function getServiceCharge(ctx: Ctx): Promise<ServiceCharge> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "restaurant.menu", "read");
    return serviceChargeTx(tx);
  });
}

async function serviceChargeTx(tx: Tx): Promise<ServiceCharge> {
  const r = (await tx.query("SELECT s.service_charge_pct::text AS pct, s.service_product_id AS product_id, p.name AS product_name FROM (SELECT 1) x LEFT JOIN rest_setting s ON TRUE LEFT JOIN product p ON p.id = s.service_product_id")).rows[0];
  return { pct: r.pct ?? "0", product_id: r.product_id ?? null, product_name: r.product_name ?? null };
}

export async function saveServiceCharge(ctx: Ctx, input: { pct: string; productId?: string }): Promise<void> {
  const d = check(z.object({ pct: z.string().trim().regex(/^\d{1,3}(\.\d{1,2})?$/, "Enter a percentage like 5 or 10.").refine((v) => Number(v) <= 100, "A service charge can't be more than 100%."), productId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)) }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, "restaurant.menu", "write");
    if (Number(d.pct) > 0 && !d.productId) throw new UserError("Choose the service product the charge is booked to.");
    if (d.productId) {
      const p = (await tx.query("SELECT kind, is_active FROM product WHERE id = $1", [d.productId])).rows[0];
      if (!p || !p.is_active) throw new UserError("That product isn't available.");
      if (p.kind !== "service") throw new UserError("The charge is booked to a Service product, not stock.");
    }
    await tx.query(
      `INSERT INTO rest_setting (tenant_id, service_charge_pct, service_product_id) VALUES ($1,$2,$3)
       ON CONFLICT (tenant_id) DO UPDATE SET service_charge_pct = $2, service_product_id = $3`,
      [ctx.tenantId, d.pct, d.productId ?? null],
    );
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, detail) VALUES ($1,$2,'restaurant.service_charge',$3,$4)", [ctx.tenantId, ctx.userId, "restaurant.menu", JSON.stringify({ pct: d.pct })]);
  });
}
