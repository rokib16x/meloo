import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { nextNumber } from "@/platform/data/numbering";
import { check, isoDate, percent, unitPrice, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { assertCan, assertCanActAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const GROUP = "chain.group";
const OUTLET = "chain.outlet";
const MENU = "chain.menu";
const PUSH = "chain.push";

function friendly(err: unknown): never {
  const u = uniqueViolation(err) ?? "";
  if (u.includes("chain_group") && u.includes("name")) throw new UserError("A group with that name already exists.");
  if (u.includes("chain_menu") && u.includes("name")) throw new UserError("A menu with that name already exists.");
  throw err;
}

// ---------------------------------------------------------------- groups

export interface GroupRow { id: string; name: string; note: string | null; outlets: { id: string; name: string }[] }

export async function createGroup(ctx: Ctx, input: { name: string; note?: string }): Promise<{ id: string }> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").max(80), note: z.string().trim().max(300).optional() }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, GROUP, "create");
    const r = await tx.query("INSERT INTO chain_group (tenant_id, name, note) VALUES ($1,$2,$3) RETURNING id", [ctx.tenantId, d.name, d.note ?? null]);
    return { id: r.rows[0].id as string };
  }).catch(friendly);
}

/** Replace a group's outlets with exactly this list. */
export async function setGroupMembers(ctx: Ctx, groupId: string, outletIds: string[]): Promise<void> {
  const ids = check(z.array(uuid()).max(2000), outletIds, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, GROUP, "write");
    await tx.query("DELETE FROM chain_group_member WHERE group_id = $1", [groupId]);
    for (const id of ids) await tx.query("INSERT INTO chain_group_member (tenant_id, group_id, outlet_id) VALUES ($1,$2,$3)", [ctx.tenantId, groupId, id]);
  });
}

export async function listGroups(ctx: Ctx): Promise<GroupRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, GROUP, "read");
    const r = await tx.query(
      `SELECT g.id, g.name, g.note,
              COALESCE((SELECT json_agg(json_build_object('id', o.id, 'name', o.name) ORDER BY o.name) FROM chain_group_member m JOIN outlet o ON o.id = m.outlet_id WHERE m.group_id = g.id), '[]') AS outlets
         FROM chain_group g ORDER BY g.name`,
    );
    return r.rows;
  });
}

// ---------------------------------------------------------------- franchise terms

export interface ChainOutlet {
  outlet_id: string; name: string; parent_name: string | null; ownership: "company" | "franchise"; franchisee_id: string | null; franchisee_name: string | null;
  royalty_pct: string; marketing_pct: string; opened_on: string | null; menu: string | null;
}

/** Every real outlet (not the company or a region) with who runs it and on what terms. Outlets never set up are company-owned. */
export async function listChainOutlets(ctx: Ctx): Promise<ChainOutlet[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, OUTLET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, OUTLET, "read");
    const r = await tx.query(
      `SELECT t.outlet_id, t.name, t.parent_name, COALESCE(c.ownership, 'company') AS ownership, c.franchisee_id, f.name AS franchisee_name,
              COALESCE(c.royalty_pct, 0)::text AS royalty_pct, COALESCE(c.marketing_pct, 0)::text AS marketing_pct, c.opened_on::text AS opened_on, mn.name AS menu
         FROM (SELECT * FROM (SELECT o.id AS outlet_id, o.name, p.name AS parent_name FROM outlet o LEFT JOIN outlet p ON p.id = o.parent_id WHERE o.kind = 'outlet' AND o.is_active) q WHERE ${scope.sql}) t
         LEFT JOIN chain_outlet c ON c.outlet_id = t.outlet_id LEFT JOIN party f ON f.id = c.franchisee_id
         LEFT JOIN chain_menu_outlet mo ON mo.outlet_id = t.outlet_id LEFT JOIN chain_menu mn ON mn.id = mo.menu_id
        ORDER BY t.parent_name NULLS FIRST, t.name`,
      scope.params,
    );
    return r.rows;
  });
}

const termsInput = z.object({
  outletId: uuid("Choose the outlet."),
  ownership: z.enum(["company", "franchise"]),
  franchiseeId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  royaltyPct: percent.default("0"),
  marketingPct: percent.default("0"),
  openedOn: isoDate.optional().or(z.literal("").transform(() => undefined)),
});

/** Say who runs an outlet. A franchised outlet needs its franchisee (a contact) and may carry a royalty and a marketing fee on net sales. */
export async function setOutletTerms(ctx: Ctx, raw: z.input<typeof termsInput>): Promise<void> {
  const d = check(termsInput, raw, UserError);
  if (d.ownership === "franchise" && !d.franchiseeId) throw new UserError("Choose the franchisee for a franchised outlet.");
  if (d.ownership === "company" && (Number(d.royaltyPct) > 0 || Number(d.marketingPct) > 0)) throw new UserError("Company-owned outlets don't pay royalties.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, OUTLET, "terms", d.outletId);
    const o = await tx.query("SELECT kind FROM outlet WHERE id = $1", [d.outletId]);
    if (!o.rows[0]) throw new UserError("That outlet doesn't exist.");
    if (o.rows[0].kind !== "outlet") throw new UserError("Terms are set on outlets, not on the company or a region.");
    if (d.franchiseeId) {
      const p = await tx.query("SELECT 1 FROM party WHERE id = $1 AND is_active", [d.franchiseeId]);
      if (!p.rowCount) throw new UserError("That franchisee doesn't exist.");
    }
    await tx.query(
      `INSERT INTO chain_outlet (tenant_id, outlet_id, ownership, franchisee_id, royalty_pct, marketing_pct, opened_on) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (tenant_id, outlet_id) DO UPDATE SET ownership = EXCLUDED.ownership, franchisee_id = EXCLUDED.franchisee_id, royalty_pct = EXCLUDED.royalty_pct, marketing_pct = EXCLUDED.marketing_pct, opened_on = EXCLUDED.opened_on`,
      [ctx.tenantId, d.outletId, d.ownership, d.franchiseeId ?? null, d.royaltyPct, d.marketingPct, d.openedOn ?? null],
    );
  });
}

// ---------------------------------------------------------------- central menus

export interface MenuRow { id: string; name: string; items: { id: string; name: string }[]; outlets: { id: string; name: string }[] }

export async function createMenu(ctx: Ctx, input: { name: string; productIds?: string[] }): Promise<{ id: string }> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter a name.").max(80), productIds: z.array(uuid()).max(2000).default([]) }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "create");
    const r = await tx.query("INSERT INTO chain_menu (tenant_id, name) VALUES ($1,$2) RETURNING id", [ctx.tenantId, d.name]);
    for (const p of d.productIds) await tx.query("INSERT INTO chain_menu_item (tenant_id, menu_id, product_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [ctx.tenantId, r.rows[0].id, p]);
    return { id: r.rows[0].id as string };
  }).catch(friendly);
}

/** Replace what is on a menu with exactly these products. */
export async function setMenuItems(ctx: Ctx, menuId: string, productIds: string[]): Promise<void> {
  const ids = check(z.array(uuid()).max(2000), productIds, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "write");
    await tx.query("DELETE FROM chain_menu_item WHERE menu_id = $1", [menuId]);
    for (const p of ids) await tx.query("INSERT INTO chain_menu_item (tenant_id, menu_id, product_id) VALUES ($1,$2,$3)", [ctx.tenantId, menuId, p]);
  });
}

/** Put outlets on a menu (or take them off with null). One menu per outlet. */
export async function assignMenu(ctx: Ctx, menuId: string | null, outletIds: string[]): Promise<void> {
  const ids = check(z.array(uuid()).max(2000), outletIds, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "write");
    for (const o of ids) {
      if (!menuId) await tx.query("DELETE FROM chain_menu_outlet WHERE outlet_id = $1", [o]);
      else await tx.query("INSERT INTO chain_menu_outlet (tenant_id, outlet_id, menu_id) VALUES ($1,$2,$3) ON CONFLICT (tenant_id, outlet_id) DO UPDATE SET menu_id = EXCLUDED.menu_id", [ctx.tenantId, o, menuId]);
    }
  });
}

export async function listMenus(ctx: Ctx): Promise<MenuRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, MENU, "read");
    const r = await tx.query(
      `SELECT m.id, m.name,
              COALESCE((SELECT json_agg(json_build_object('id', p.id, 'name', p.name) ORDER BY p.name) FROM chain_menu_item i JOIN product p ON p.id = i.product_id WHERE i.menu_id = m.id), '[]') AS items,
              COALESCE((SELECT json_agg(json_build_object('id', o.id, 'name', o.name) ORDER BY o.name) FROM chain_menu_outlet mo JOIN outlet o ON o.id = mo.outlet_id WHERE mo.menu_id = m.id), '[]') AS outlets
         FROM chain_menu m ORDER BY m.name`,
    );
    return r.rows;
  });
}

/**
 * The products an outlet may sell, or null when it has no central menu (it sells everything). Used by the till to
 * hide what is off the menu; it reveals only product ids, so it needs no chain permission.
 */
export async function menuProductIds(tx: Tx, outletId: string): Promise<string[] | null> {
  const m = await tx.query("SELECT menu_id FROM chain_menu_outlet WHERE outlet_id = $1", [outletId]);
  if (!m.rows[0]) return null;
  return (await tx.query("SELECT product_id FROM chain_menu_item WHERE menu_id = $1", [m.rows[0].menu_id])).rows.map((r) => r.product_id as string);
}

// ---------------------------------------------------------------- price pushes

export interface PushRow {
  id: string; number: string; name: string; effective_from: string; status: "draft" | "pushed" | "cancelled"; note: string | null; created_at: string; pushed_at: string | null;
  lines: { product_id: string; product_name: string; price: string; base_price: string }[]; outlets: { id: string; name: string }[];
}

const pushInput = z.object({
  name: z.string().trim().min(1, "Name the price change.").max(100),
  effectiveFrom: isoDate,
  note: z.string().trim().max(500).optional(),
  outletIds: z.array(uuid()).default([]),
  groupIds: z.array(uuid()).default([]),
  allOutlets: z.boolean().default(false),
  lines: z.array(z.object({ productId: uuid("Choose a product."), price: unitPrice })).min(1, "Add at least one price.").max(1000),
});

/** Draft a price change for some outlets (picked one by one, by group, or all). Nothing changes until it is pushed. */
export async function createPricePush(ctx: Ctx, raw: z.input<typeof pushInput>): Promise<PushRow> {
  const d = check(pushInput, raw, UserError);
  if (new Set(d.lines.map((l) => l.productId)).size !== d.lines.length) throw new UserError("A product is listed twice.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PUSH, "create");
    const outlets = await tx.query(
      `SELECT DISTINCT o.id FROM outlet o
        WHERE o.kind = 'outlet' AND o.is_active AND ($1 OR o.id = ANY($2::uuid[]) OR o.id IN (SELECT outlet_id FROM chain_group_member WHERE group_id = ANY($3::uuid[])))`,
      [d.allOutlets, d.outletIds, d.groupIds],
    );
    if (!outlets.rowCount) throw new UserError("Choose at least one outlet, group, or all outlets.");
    const number = await nextNumber(tx, ctx.tenantId, "chain.push", "PP");
    const p = await tx.query("INSERT INTO chain_price_push (tenant_id, number, name, effective_from, note, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [ctx.tenantId, number, d.name, d.effectiveFrom, d.note ?? null, ctx.userId]);
    for (const l of d.lines) await tx.query("INSERT INTO chain_price_push_line (tenant_id, push_id, product_id, price) VALUES ($1,$2,$3,$4)", [ctx.tenantId, p.rows[0].id, l.productId, l.price]);
    for (const o of outlets.rows) await tx.query("INSERT INTO chain_price_push_target (tenant_id, push_id, outlet_id) VALUES ($1,$2,$3)", [ctx.tenantId, p.rows[0].id, o.id]);
    return pushViewTx(tx, p.rows[0].id as string);
  });
}

async function pushViewTx(tx: Tx, id: string): Promise<PushRow> {
  const r = await tx.query(
    `SELECT k.id, k.number, k.name, k.effective_from::text AS effective_from, k.status, k.note, k.created_at::text AS created_at, k.pushed_at::text AS pushed_at,
            COALESCE((SELECT json_agg(json_build_object('product_id', p.id, 'product_name', p.name, 'price', l.price::text, 'base_price', p.sale_price::text) ORDER BY p.name) FROM chain_price_push_line l JOIN product p ON p.id = l.product_id WHERE l.push_id = k.id), '[]') AS lines,
            COALESCE((SELECT json_agg(json_build_object('id', o.id, 'name', o.name) ORDER BY o.name) FROM chain_price_push_target t JOIN outlet o ON o.id = t.outlet_id WHERE t.push_id = k.id), '[]') AS outlets
       FROM chain_price_push k WHERE k.id = $1`,
    [id],
  );
  if (!r.rows[0]) throw new UserError("That price push doesn't exist.");
  return r.rows[0];
}

export async function getPricePush(ctx: Ctx, id: string): Promise<PushRow> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PUSH, "read");
    return pushViewTx(tx, id);
  });
}

export async function listPricePushes(ctx: Ctx): Promise<PushRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PUSH, "read");
    const ids = await tx.query("SELECT id FROM chain_price_push ORDER BY created_at DESC LIMIT 100");
    const out: PushRow[] = [];
    for (const r of ids.rows) out.push(await pushViewTx(tx, r.id as string));
    return out;
  });
}

/** Send a drafted price change to its outlets. From its start date the till at each outlet charges the new prices. */
export async function applyPricePush(ctx: Ctx, id: string): Promise<PushRow> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanActAt(tx, ctx, catalogue, PUSH, "push", null);
    const k = (await tx.query("SELECT status, effective_from::text AS eff FROM chain_price_push WHERE id = $1", [id])).rows[0];
    if (!k) throw new UserError("That price push doesn't exist.");
    if (k.status !== "draft") throw new UserError(k.status === "pushed" ? "That price change was already pushed." : "That price change was cancelled.");
    if (k.eff < new Date().toISOString().slice(0, 10)) throw new UserError("The start date has passed. Draft a new change that starts today or later.");
    await tx.query(
      `INSERT INTO chain_outlet_price (tenant_id, push_id, outlet_id, product_id, price, effective_from)
       SELECT $1, $2, t.outlet_id, l.product_id, l.price, $3::date FROM chain_price_push_target t JOIN chain_price_push_line l ON l.push_id = t.push_id WHERE t.push_id = $2`,
      [ctx.tenantId, id, k.eff],
    );
    await tx.query("UPDATE chain_price_push SET status = 'pushed', pushed_by = $2, pushed_at = now() WHERE id = $1", [id, ctx.userId]);
    return pushViewTx(tx, id);
  });
}

/** Withdraw a price change, drafted or already pushed. Outlets fall back to whatever applied before it. */
export async function cancelPricePush(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PUSH, "write");
    const k = (await tx.query("SELECT status FROM chain_price_push WHERE id = $1", [id])).rows[0];
    if (!k) throw new UserError("That price push doesn't exist.");
    if (k.status === "cancelled") throw new UserError("That price change is already cancelled.");
    await tx.query("UPDATE chain_price_push SET status = 'cancelled' WHERE id = $1", [id]);
  });
}

export interface OutletPrice { outlet_id: string; outlet_name: string; price: string; source: string | null; effective_from: string | null }

/** What each outlet charges for a product today, and which push set it. */
export async function pricesForProduct(ctx: Ctx, productId: string): Promise<OutletPrice[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, PUSH, "read");
    const r = await tx.query(
      `SELECT o.id AS outlet_id, o.name AS outlet_name, COALESCE(e.price, p.sale_price)::text AS price, e.number AS source, e.effective_from::text AS effective_from
         FROM outlet o CROSS JOIN (SELECT sale_price FROM product WHERE id = $1) p
         LEFT JOIN LATERAL (SELECT x.price, k.number, x.effective_from FROM chain_outlet_price x JOIN chain_price_push k ON k.id = x.push_id AND k.status = 'pushed'
                             WHERE x.outlet_id = o.id AND x.product_id = $1 AND x.effective_from <= current_date ORDER BY x.effective_from DESC, k.pushed_at DESC LIMIT 1) e ON true
        WHERE o.kind = 'outlet' AND o.is_active ORDER BY o.name`,
      [productId],
    );
    return r.rows;
  });
}

// ---------------------------------------------------------------- franchise reporting

export interface FranchiseRow {
  outlet_id: string; outlet_name: string; parent_name: string | null; ownership: "company" | "franchise"; franchisee_id: string | null; franchisee_name: string | null;
  orders: number; net_sales: string; tax: string; avg_ticket: string; royalty_pct: string; marketing_pct: string; royalty: string; marketing: string; fees: string;
}
export interface FranchiseReport {
  rows: FranchiseRow[];
  totals: { orders: number; net_sales: string; royalty: string; marketing: string; fees: string };
  by_franchisee: { franchisee_id: string; franchisee_name: string; outlets: number; net_sales: string; fees: string }[];
}

/**
 * Sales, royalty and marketing fee per outlet for a period. Net sales are till sales minus refunds, before tax.
 * Fees are a share of net sales and apply only to franchised outlets. People see only the outlets they are scoped to.
 */
export async function franchiseReport(ctx: Ctx, f: { from: string; to: string; groupId?: string; ownership?: "company" | "franchise" }): Promise<FranchiseReport> {
  check(z.object({ from: isoDate, to: isoDate }), { from: f.from, to: f.to }, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, OUTLET, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, OUTLET, "read");
    const params = [...scope.params];
    const extra: string[] = [];
    if (f.groupId) extra.push(`t.outlet_id IN (SELECT outlet_id FROM chain_group_member WHERE group_id = $${params.push(f.groupId)})`);
    if (f.ownership) extra.push(`COALESCE(c.ownership, 'company') = $${params.push(f.ownership)}`);
    const from = `$${params.push(f.from)}`;
    const to = `$${params.push(f.to)}`;
    const r = await tx.query(
      `WITH sales AS (
         SELECT outlet_id, count(*) FILTER (WHERE kind = 'sale')::int AS orders,
                COALESCE(sum(CASE WHEN kind = 'sale' THEN subtotal ELSE -subtotal END), 0) AS net, COALESCE(sum(CASE WHEN kind = 'sale' THEN tax_total ELSE -tax_total END), 0) AS tax
           FROM pos_order WHERE created_at::date BETWEEN ${from} AND ${to} GROUP BY outlet_id
       ), rows AS (
         SELECT t.outlet_id, t.name AS outlet_name, t.parent_name, COALESCE(c.ownership, 'company') AS ownership, c.franchisee_id, fr.name AS franchisee_name,
                COALESCE(s.orders, 0) AS orders, COALESCE(s.net, 0)::numeric(20, 2) AS net, COALESCE(s.tax, 0)::numeric(20, 2) AS tax,
                COALESCE(c.royalty_pct, 0) AS royalty_pct, COALESCE(c.marketing_pct, 0) AS marketing_pct,
                round(COALESCE(s.net, 0) * COALESCE(c.royalty_pct, 0) / 100, 2) AS royalty, round(COALESCE(s.net, 0) * COALESCE(c.marketing_pct, 0) / 100, 2) AS marketing
           FROM (SELECT * FROM (SELECT o.id AS outlet_id, o.name, p.name AS parent_name FROM outlet o LEFT JOIN outlet p ON p.id = o.parent_id WHERE o.kind = 'outlet' AND o.is_active) q WHERE ${scope.sql}) t
           LEFT JOIN chain_outlet c ON c.outlet_id = t.outlet_id LEFT JOIN party fr ON fr.id = c.franchisee_id LEFT JOIN sales s ON s.outlet_id = t.outlet_id
          WHERE true${extra.length ? " AND " + extra.join(" AND ") : ""}
       )
       SELECT outlet_id, outlet_name, parent_name, ownership, franchisee_id, franchisee_name, orders, net::text AS net_sales, tax::text AS tax,
              CASE WHEN orders > 0 THEN round(net / orders, 2) ELSE 0 END::text AS avg_ticket, royalty_pct::text AS royalty_pct, marketing_pct::text AS marketing_pct,
              royalty::text AS royalty, marketing::text AS marketing, (royalty + marketing)::text AS fees
         FROM rows ORDER BY net DESC, outlet_name`,
      params,
    );
    const rows = r.rows as FranchiseRow[];
    const sum = async (field: "net_sales" | "royalty" | "marketing" | "fees", of = rows) => (await tx.query("SELECT COALESCE(sum(v::numeric), 0)::numeric(20, 2)::text AS s FROM unnest($1::text[]) v", [of.map((x) => x[field])])).rows[0].s as string;
    const totals = { orders: rows.reduce((n, x) => n + x.orders, 0), net_sales: await sum("net_sales"), royalty: await sum("royalty"), marketing: await sum("marketing"), fees: await sum("fees") };
    const by = new Map<string, FranchiseRow[]>();
    for (const x of rows) if (x.franchisee_id) by.set(x.franchisee_id, [...(by.get(x.franchisee_id) ?? []), x]);
    const by_franchisee = [];
    for (const [id, list] of by) by_franchisee.push({ franchisee_id: id, franchisee_name: list[0]!.franchisee_name!, outlets: list.length, net_sales: await sum("net_sales", list), fees: await sum("fees", list) });
    by_franchisee.sort((a, b) => Number(b.net_sales) - Number(a.net_sales));
    return { rows, totals, by_franchisee };
  });
}


