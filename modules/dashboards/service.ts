import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { check, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { ForbiddenError, assertCan, canActAt, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { METRICS, metricByKey, type Series, type Single, type Unit } from "./metrics";

const BOARD = "dashboards.board";
const TILE = "dashboards.tile";

export interface Board { id: string; name: string; owner_id: string; owner_name: string; is_shared: boolean; mine: boolean; tiles: number }
export interface Tile { id: string; board_id: string; seq: number; metric: string; view: "bars" | "table"; title: string | null; days: number | null }
/** A tile with its figures, or the reason there are none (the viewer may not read that app, or the app is not switched on here). */
export type TileView = Tile & { label: string; unit: Unit; shape: "series" | "single"; data: { status: "ok"; result: Series | Single } | { status: "denied" | "unavailable" } };

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("You already have a board with that name.");
  throw err;
};

/** The measures a tile can show, for the picker. */
export const listMetrics = () => METRICS.map((m) => ({ key: m.key, label: m.label, group: m.group, unit: m.unit, shape: m.shape, period: !!m.period }));

/** Boards the person owns, and boards others shared. */
export async function listBoards(ctx: Ctx): Promise<Board[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOARD, "read");
    return (await tx.query(
      `SELECT b.id, b.name, b.owner_id, u.name AS owner_name, b.is_shared, (b.owner_id = $1) AS mine, (SELECT count(*)::int FROM dash_tile t WHERE t.board_id = b.id) AS tiles
         FROM dash_board b JOIN app_user u ON u.id = b.owner_id WHERE b.owner_id = $1 OR b.is_shared ORDER BY (b.owner_id = $1) DESC, b.name`,
      [ctx.userId],
    )).rows as Board[];
  });
}

async function boardTx(tx: import("@/platform/db/pool").Tx, ctx: Ctx, id: string, forChange: boolean): Promise<{ id: string; name: string; owner_id: string; is_shared: boolean }> {
  await assertCan(tx, ctx, catalogue, BOARD, forChange ? "write" : "read");
  const b = (await tx.query("SELECT id, name, owner_id, is_shared FROM dash_board WHERE id = $1 AND (owner_id = $2 OR is_shared)", [id, ctx.userId])).rows[0];
  if (!b) throw new UserError("That board isn't available.");
  // Someone else's board can be changed only by a manager.
  if (forChange && b.owner_id !== ctx.userId && !(await canActAt(tx, ctx, catalogue, BOARD, "manage", null))) throw new ForbiddenError(BOARD, "write");
  return b;
}

export async function createBoard(ctx: Ctx, input: { name: string; shared?: boolean }): Promise<Board> {
  const d = check(z.object({ name: z.string().trim().min(1, "Give the board a name.").max(80), shared: z.boolean().optional() }), input, UserError);
  const id = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOARD, "create");
    return (await tx.query("INSERT INTO dash_board (tenant_id, name, owner_id, is_shared) VALUES ($1,$2,$3,$4) RETURNING id", [ctx.tenantId, d.name, ctx.userId, d.shared ?? false])).rows[0].id as string;
  }).catch(friendly);
  return (await listBoards(ctx)).find((b) => b.id === id)!;
}

export async function updateBoard(ctx: Ctx, id: string, input: { name?: string; shared?: boolean }): Promise<void> {
  const d = check(z.object({ name: z.string().trim().min(1, "Give the board a name.").max(80).optional(), shared: z.boolean().optional() }), input, UserError);
  await withTenant(ctx.tenantId, async (tx) => {
    await boardTx(tx, ctx, id, true);
    if (d.name !== undefined) await tx.query("UPDATE dash_board SET name = $2 WHERE id = $1", [id, d.name]);
    if (d.shared !== undefined) await tx.query("UPDATE dash_board SET is_shared = $2 WHERE id = $1", [id, d.shared]);
  }).catch(friendly);
}

export async function deleteBoard(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await boardTx(tx, ctx, id, true);
    await tx.query("DELETE FROM dash_board WHERE id = $1", [id]);
  });
}

const tileInput = z.object({
  metric: z.string().min(1, "Choose what to show."),
  view: z.enum(["bars", "table"]).default("bars"),
  title: z.string().trim().max(80).optional(),
  days: z.union([z.literal(""), z.null(), z.coerce.number().int().refine((n) => [7, 30, 90, 365].includes(n), "Choose 7, 30, 90 or 365 days, or all time.")]).transform((v) => (v === "" || v === null ? null : v)).optional(),
});

export async function addTile(ctx: Ctx, boardId: string, input: z.input<typeof tileInput>): Promise<void> {
  const d = check(tileInput, input, UserError);
  const m = metricByKey(d.metric);
  if (!m) throw new UserError("That measure isn't available.");
  await withTenant(ctx.tenantId, async (tx) => {
    await boardTx(tx, ctx, boardId, true);
    const n = (await tx.query("SELECT COALESCE(max(seq), 0)::int + 1 AS n, count(*)::int AS c FROM dash_tile WHERE board_id = $1", [boardId])).rows[0];
    if (n.c >= 24) throw new UserError("A board holds at most 24 tiles.");
    await tx.query("INSERT INTO dash_tile (tenant_id, board_id, seq, metric, view, title, days) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ctx.tenantId, boardId, n.n, d.metric, d.view, d.title || null, m.period ? d.days ?? null : null]);
  });
}

export async function removeTile(ctx: Ctx, tileId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const t = (await tx.query("SELECT board_id FROM dash_tile WHERE id = $1", [tileId])).rows[0];
    if (!t) throw new UserError("That tile isn't available.");
    await boardTx(tx, ctx, t.board_id as string, true);
    await tx.query("DELETE FROM dash_tile WHERE id = $1", [tileId]);
  });
}

/** Swap a tile with its neighbour above or below. */
export async function moveTile(ctx: Ctx, tileId: string, direction: "up" | "down"): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const t = (await tx.query("SELECT id, board_id, seq FROM dash_tile WHERE id = $1", [tileId])).rows[0];
    if (!t) throw new UserError("That tile isn't available.");
    await boardTx(tx, ctx, t.board_id as string, true);
    const other = (await tx.query(`SELECT id, seq FROM dash_tile WHERE board_id = $1 AND seq ${direction === "up" ? "<" : ">"} $2 ORDER BY seq ${direction === "up" ? "DESC" : "ASC"} LIMIT 1`, [t.board_id, t.seq])).rows[0];
    if (!other) return;
    // The two seq values are swapped through a spare one because (board_id, seq) is unique.
    await tx.query("UPDATE dash_tile SET seq = -1 WHERE id = $1", [t.id]);
    await tx.query("UPDATE dash_tile SET seq = $2 WHERE id = $1", [other.id, t.seq]);
    await tx.query("UPDATE dash_tile SET seq = $2 WHERE id = $1", [t.id, other.seq]);
  });
}

/** A board with every tile's figures, read as the viewer: a tile whose app they cannot read shows "no access" instead of someone else's numbers. */
export async function getBoard(ctx: Ctx, id: string): Promise<{ board: Board; tiles: TileView[] }> {
  const board = (await listBoards(ctx)).find((b) => b.id === id);
  if (!board) throw new UserError("That board isn't available.");
  const tiles = await withTenant(ctx.tenantId, async (tx) => (await tx.query("SELECT id, board_id, seq, metric, view, title, days FROM dash_tile WHERE board_id = $1 ORDER BY seq", [id])).rows as Tile[]);
  const views = await Promise.all(tiles.map(async (t): Promise<TileView> => {
    const m = metricByKey(t.metric);
    if (!m) return { ...t, label: t.metric, unit: "count", shape: "single", data: { status: "unavailable" } };
    const base = { ...t, label: m.label, unit: m.unit, shape: m.shape };
    try {
      return { ...base, data: { status: "ok", result: await m.run(ctx, { days: t.days ?? undefined }) } };
    } catch (e) {
      // Not allowed, or the app is not installed for this company: either way there is nothing to show this person.
      if (e instanceof ForbiddenError || e instanceof UserError || /unknown entity|no such entity|not installed/i.test(String((e as Error).message))) return { ...base, data: { status: e instanceof ForbiddenError ? "denied" : "unavailable" } };
      throw e;
    }
  }));
  return { board, tiles: views };
}

export { TILE };
