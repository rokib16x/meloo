import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check, isoDate } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const ITEM = "todo.item";
export interface Item { id: string; owner_id: string; title: string; note: string | null; due_date: string | null; priority: number; done_at: string | null; created_at: string }

const itemInput = z.object({
  title: z.string().trim().min(1, "Write what needs doing.").max(200),
  note: z.string().trim().max(2000).optional().transform((v) => (v === undefined ? undefined : v || null)),
  dueDate: z.union([isoDate, z.literal(""), z.null()]).transform((v) => v || null).optional(),
  priority: z.coerce.number().int().min(0).max(2).optional(),
});
export type ItemInput = z.input<typeof itemInput>;

export async function addItem(ctx: Ctx, raw: ItemInput): Promise<Item> {
  const d = check(itemInput, raw, UserError);
  return withTenant(ctx.tenantId, (tx) => insertRow<Item>(tx, ctx, catalogue, ITEM, { owner_id: ctx.userId, title: d.title, note: d.note ?? null, due_date: d.dueDate ?? null, priority: d.priority ?? 0 }));
}

export async function updateItem(ctx: Ctx, id: string, raw: Partial<ItemInput>): Promise<Item> {
  const d = check(itemInput.partial(), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const v: Record<string, unknown> = {};
    if (d.title !== undefined) v.title = d.title;
    if (d.note !== undefined) v.note = d.note;
    if (d.dueDate !== undefined) v.due_date = d.dueDate;
    if (d.priority !== undefined) v.priority = d.priority;
    return Object.keys(v).length ? updateRow<Item>(tx, ctx, catalogue, ITEM, id, v) : getRow<Item>(tx, ctx, catalogue, ITEM, id);
  });
}

/** Tick an item off, or put it back on the list. */
export async function setDone(ctx: Ctx, id: string, done: boolean): Promise<Item> {
  return withTenant(ctx.tenantId, async (tx) => {
    const cur = await getRow<Item>(tx, ctx, catalogue, ITEM, id);
    if (!!cur.done_at === done) return cur;
    return updateRow<Item>(tx, ctx, catalogue, ITEM, id, { done_at: done ? new Date().toISOString() : null });
  });
}

export const deleteItem = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, ITEM, id));

export type Bucket = "overdue" | "today" | "upcoming" | "later" | "done";
export interface Grouped { overdue: Item[]; today: Item[]; upcoming: Item[]; later: Item[]; done: Item[] }

/** The person's list in the order they would work through it: late, today, the next week, later or undated, and what is finished (the last 30). */
export async function myList(ctx: Ctx, today = new Date().toISOString().slice(0, 10)): Promise<Grouped> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ITEM, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ITEM, "read");
    const rows = (await tx.query(
      `SELECT id, owner_id, title, note, due_date::text, priority, done_at::text, created_at::text,
              CASE WHEN done_at IS NOT NULL THEN 'done' WHEN due_date < $${scope.params.length + 1}::date THEN 'overdue' WHEN due_date = $${scope.params.length + 1}::date THEN 'today'
                   WHEN due_date <= $${scope.params.length + 1}::date + 7 THEN 'upcoming' ELSE 'later' END AS bucket
         FROM todo_item WHERE ${scope.sql} AND (done_at IS NULL OR done_at > now() - interval '30 days')
        ORDER BY due_date NULLS LAST, priority DESC, created_at`,
      [...scope.params, today],
    )).rows as (Item & { bucket: Bucket })[];
    const out: Grouped = { overdue: [], today: [], upcoming: [], later: [], done: [] };
    for (const r of rows) out[r.bucket].push(r);
    out.done.sort((a, b) => (b.done_at ?? "").localeCompare(a.done_at ?? ""));
    return out;
  });
}

/** How many things are waiting for today or are late, for a badge. */
export async function dueCount(ctx: Ctx, today = new Date().toISOString().slice(0, 10)): Promise<number> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, ITEM, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, ITEM, "read");
    return (await tx.query(`SELECT count(*)::int AS n FROM todo_item WHERE ${scope.sql} AND done_at IS NULL AND due_date <= $${scope.params.length + 1}::date`, [...scope.params, today])).rows[0].n as number;
  });
}
