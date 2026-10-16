import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const TEAM = "helpdesk.team";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export interface Window { weekday: number; start: string; end: string }
export interface WorkingHours { timezone: string; windows: Window[] }

export async function getWorkingHours(ctx: Ctx): Promise<WorkingHours> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TEAM, "read");
    const tz = (await tx.query("SELECT timezone FROM helpdesk_calendar")).rows[0]?.timezone as string | undefined;
    const rows = (await tx.query("SELECT weekday, to_char(start_time, 'HH24:MI') AS start, to_char(end_time, 'HH24:MI') AS end FROM helpdesk_hours ORDER BY weekday, start_time")).rows as Window[];
    return { timezone: tz ?? "Asia/Dhaka", windows: rows };
  });
}

/** Replace the helpdesk's weekly hours (up to two windows a day). An empty list means open round the clock. */
export async function saveWorkingHours(ctx: Ctx, input: { timezone?: string; windows: Window[] }): Promise<void> {
  const d = check(z.object({ timezone: z.string().trim().min(1).default("Asia/Dhaka"), windows: z.array(z.object({ weekday: z.coerce.number().int().min(0).max(6), start: z.string().regex(TIME, "Enter times like 09:00."), end: z.string().regex(TIME, "Enter times like 17:00.") })).max(14) }), input, UserError);
  const sorted = [...d.windows].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
  for (const [i, w] of sorted.entries()) {
    if (w.end <= w.start) throw new UserError("Each window must end after it starts.");
    const next = sorted[i + 1];
    if (next && next.weekday === w.weekday && next.start < w.end) throw new UserError("Two windows on the same day overlap.");
  }
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TEAM, "write");
    if (!(await tx.query("SELECT 1 FROM pg_timezone_names WHERE name = $1", [d.timezone])).rowCount) throw new UserError("That time zone isn't known. Use a name like Asia/Dhaka.");
    await tx.query("INSERT INTO helpdesk_calendar (tenant_id, timezone) VALUES ($1,$2) ON CONFLICT (tenant_id) DO UPDATE SET timezone = $2", [ctx.tenantId, d.timezone]);
    await tx.query("DELETE FROM helpdesk_hours");
    for (const w of sorted) await tx.query("INSERT INTO helpdesk_hours (tenant_id, weekday, start_time, end_time) VALUES ($1,$2,$3,$4)", [ctx.tenantId, w.weekday, w.start, w.end]);
  });
}

/**
 * The moment `hours` of working time after `from`: only the time inside the weekly windows counts (nights, weekends and gaps are skipped).
 * With no windows set it is simply `hours` later. Looks up to four months ahead; a target further away than that is clamped to the last open moment found.
 */
export async function addWorkingHoursTx(tx: Tx, from: string, hours: string): Promise<string> {
  const has = (await tx.query("SELECT 1 FROM helpdesk_hours LIMIT 1")).rowCount;
  if (!has) return (await tx.query("SELECT ($1::timestamptz + make_interval(secs => $2::numeric * 3600))::text AS d", [from, hours])).rows[0].d as string;
  const tz = (await tx.query("SELECT COALESCE((SELECT timezone FROM helpdesk_calendar), 'Asia/Dhaka') AS tz")).rows[0].tz as string;
  const segs = (await tx.query(
    `WITH days AS (SELECT g::date AS day FROM generate_series(($1::timestamptz AT TIME ZONE $2)::date, ($1::timestamptz AT TIME ZONE $2)::date + 120, interval '1 day') AS g)
     SELECT greatest(((days.day + w.start_time) AT TIME ZONE $2), $1::timestamptz)::text AS s, ((days.day + w.end_time) AT TIME ZONE $2)::text AS e,
            extract(epoch FROM (((days.day + w.end_time) AT TIME ZONE $2) - greatest(((days.day + w.start_time) AT TIME ZONE $2), $1::timestamptz)))::numeric AS len
       FROM days JOIN helpdesk_hours w ON w.weekday = extract(dow FROM days.day)::int
      WHERE ((days.day + w.end_time) AT TIME ZONE $2) > $1::timestamptz ORDER BY 1`,
    [from, tz],
  )).rows as { s: string; e: string; len: string }[];
  let left = Number((await tx.query("SELECT ($1::numeric * 3600)::text AS x", [hours])).rows[0].x);
  for (const g of segs) {
    const len = Number(g.len);
    if (len >= left) return (await tx.query("SELECT ($1::timestamptz + make_interval(secs => $2::numeric))::text AS d", [g.s, String(left)])).rows[0].d as string;
    left -= len;
  }
  return segs.length ? segs[segs.length - 1]!.e : ((await tx.query("SELECT ($1::timestamptz + make_interval(secs => $2::numeric * 3600))::text AS d", [from, hours])).rows[0].d as string);
}
