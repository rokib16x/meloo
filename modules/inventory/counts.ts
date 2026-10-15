import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { nextNumber } from "@/platform/data/numbering";
import { check, uuid } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, assertCanActAt, assertCanCreateAt, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { adjustStock } from "./service";

const COUNT = "inventory.count";

export interface CountSession { id: string; number: string; status: "open" | "applied" | "cancelled"; location_name: string; created_at: string; lines: number; counted: number; differences: number }
export interface CountLine { id: string; product_id: string; sku: string; product_name: string; uom: string; lot_id: string | null; lot_code: string | null; expected: string; counted: string | null; difference: string | null; applied: boolean }

/** Start a count sheet for a place: one line per product and batch the books say is there. */
export async function startCount(ctx: Ctx, input: { locationId: string }): Promise<{ id: string; number: string }> {
  const d = check(z.object({ locationId: uuid("Choose where you are counting.") }), input, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const loc = (await tx.query("SELECT id, outlet_id, kind FROM location WHERE id = $1 AND is_active", [d.locationId])).rows[0];
    if (!loc || loc.kind !== "internal") throw new UserError("Choose a place where stock is kept.");
    await assertCanCreateAt(tx, ctx, catalogue, COUNT, loc.outlet_id);
    const number = await nextNumber(tx, ctx.tenantId, "inventory.count", "CNT");
    const s = (await tx.query("INSERT INTO count_session (tenant_id, outlet_id, location_id, number, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.tenantId, loc.outlet_id, loc.id, number, ctx.userId])).rows[0];
    await tx.query(
      `INSERT INTO count_line (tenant_id, session_id, product_id, lot_id, expected)
       SELECT $1, $2, b.product_id, b.lot_id, b.qty FROM stock_balance b WHERE b.location_id = $3 AND b.qty <> 0`,
      [ctx.tenantId, s.id, loc.id],
    );
    return { id: s.id as string, number };
  });
}

export async function listCounts(ctx: Ctx): Promise<CountSession[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, COUNT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, COUNT, "read");
    return (
      await tx.query(
        `SELECT s.id, s.number, s.status, l.name AS location_name, s.created_at::text,
                (SELECT count(*)::int FROM count_line c WHERE c.session_id = s.id) AS lines,
                (SELECT count(*)::int FROM count_line c WHERE c.session_id = s.id AND c.counted IS NOT NULL) AS counted,
                (SELECT count(*)::int FROM count_line c WHERE c.session_id = s.id AND c.counted IS NOT NULL AND c.counted <> c.expected) AS differences
           FROM (SELECT * FROM count_session WHERE ${scope.sql}) s JOIN location l ON l.id = s.location_id ORDER BY s.created_at DESC LIMIT 200`,
        scope.params,
      )
    ).rows;
  });
}

export async function getCount(ctx: Ctx, id: string): Promise<{ session: CountSession & { location_id: string }; lines: CountLine[] }> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, COUNT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, COUNT, "read", 2);
    const s = (
      await tx.query(
        `SELECT s.id, s.number, s.status, s.location_id, l.name AS location_name, s.created_at::text, 0 AS lines, 0 AS counted, 0 AS differences
           FROM (SELECT * FROM count_session WHERE ${scope.sql}) s JOIN location l ON l.id = s.location_id WHERE s.id = $1`,
        [id, ...scope.params],
      )
    ).rows[0];
    if (!s) throw new UserError("That count doesn't exist or you can't see it.");
    const lines = (
      await tx.query(
        `SELECT c.id, c.product_id, p.sku, p.name AS product_name, u.name AS uom, c.lot_id, lt.code AS lot_code, c.expected::text, c.counted::text, (c.counted - c.expected)::text AS difference, c.applied
           FROM count_line c JOIN product p ON p.id = c.product_id JOIN uom u ON u.id = p.uom_id LEFT JOIN lot lt ON lt.id = c.lot_id WHERE c.session_id = $1 ORDER BY p.name, lt.code`,
        [id],
      )
    ).rows;
    return { session: s, lines };
  });
}

/** Enter what was counted for lines of an open sheet. A blank leaves the line uncounted; a product not on the sheet can be added. */
export async function saveCounts(ctx: Ctx, id: string, entries: { lineId?: string; productId?: string; lotId?: string; counted: string }[]): Promise<void> {
  const rows = check(z.array(z.object({ lineId: z.string().uuid().optional(), productId: z.string().uuid().optional(), lotId: z.string().uuid().optional(), counted: z.string().trim().regex(/^(\d{1,17}(\.\d{1,6})?)?$/, "Enter counts as plain numbers like 12 or 2.5.") })).max(2000), entries, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    const s = (await tx.query("SELECT outlet_id, status FROM count_session WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!s) throw new UserError("That count doesn't exist.");
    await assertCanActAt(tx, ctx, catalogue, COUNT, "write", s.outlet_id);
    if (s.status !== "open") throw new UserError("This count is closed.");
    for (const r of rows) {
      const value = r.counted === "" ? null : r.counted;
      if (r.lineId) {
        const u = await tx.query("UPDATE count_line SET counted = $2 WHERE id = $1 AND session_id = $3 AND NOT applied", [r.lineId, value, id]);
        if (!u.rowCount) throw new UserError("One of the lines isn't on this sheet.");
      } else if (r.productId && value !== null) {
        await tx.query(
          `INSERT INTO count_line (tenant_id, session_id, product_id, lot_id, expected, counted) VALUES ($1,$2,$3,$4,0,$5)
           ON CONFLICT (tenant_id, session_id, product_id, COALESCE(lot_id, '00000000-0000-0000-0000-000000000000'::uuid)) DO UPDATE SET counted = EXCLUDED.counted`,
          [ctx.tenantId, id, r.productId, r.lotId ?? null, value],
        );
      }
    }
  });
}

/**
 * Make the books match the count: for every counted line, stock is set to the counted amount (what is there now, not what was expected
 * when the sheet was made, so movements since then are respected). Needs the "adjust" permission. If it stops part-way, run it again:
 * lines already done are skipped.
 */
export async function applyCount(ctx: Ctx, id: string): Promise<{ adjusted: number }> {
  const s = await withTenant(ctx.tenantId, async (tx) => {
    const x = (await tx.query("SELECT outlet_id, location_id, status, number FROM count_session WHERE id = $1", [id])).rows[0];
    if (!x) throw new UserError("That count doesn't exist.");
    await assertCanActAt(tx, ctx, catalogue, "inventory.move", "adjust", x.outlet_id);
    if (x.status !== "open") throw new UserError("This count is already closed.");
    return x as { outlet_id: string; location_id: string; number: string };
  });
  const todo = await withTenant(ctx.tenantId, async (tx) => (await tx.query("SELECT id, product_id, lot_id, counted::text FROM count_line WHERE session_id = $1 AND counted IS NOT NULL AND NOT applied ORDER BY id", [id])).rows);
  let adjusted = 0;
  for (const l of todo) {
    const move = await adjustStock(ctx, { productId: l.product_id, locationId: s.location_id, lotId: l.lot_id, countedQty: l.counted, note: `Count ${s.number}` });
    if (move) adjusted++;
    await withTenant(ctx.tenantId, (tx) => tx.query("UPDATE count_line SET applied = true WHERE id = $1", [l.id]));
  }
  await withTenant(ctx.tenantId, async (tx) => {
    await tx.query("UPDATE count_session SET status = 'applied', applied_by = $2, applied_at = now() WHERE id = $1", [id, ctx.userId]);
    await tx.query("INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, detail) VALUES ($1,$2,'inventory.count_applied','inventory',$3,$4)", [ctx.tenantId, ctx.userId, "count", JSON.stringify({ number: s.number, adjusted })]);
  });
  return { adjusted };
}

export async function cancelCount(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const s = (await tx.query("SELECT outlet_id, status FROM count_session WHERE id = $1 FOR UPDATE", [id])).rows[0];
    if (!s) throw new UserError("That count doesn't exist.");
    await assertCanActAt(tx, ctx, catalogue, COUNT, "write", s.outlet_id);
    if (s.status !== "open") throw new UserError("This count is already closed.");
    if ((await tx.query("SELECT 1 FROM count_line WHERE session_id = $1 AND applied LIMIT 1", [id])).rowCount) throw new UserError("Part of this count was already applied. Apply the rest instead.");
    await tx.query("UPDATE count_session SET status = 'cancelled' WHERE id = $1", [id]);
  });
}
