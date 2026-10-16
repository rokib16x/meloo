import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check, uuid } from "@/platform/data/validate";
import { UserError, pgCode } from "@/platform/errors";
import { queueMail } from "@/platform/mail/outbox";
import { assertCan, scopedWhere, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const EVENT = "calendar.event";

export type Repeat = "daily" | "weekly" | "biweekly" | "monthly";
export type Attendance = "invited" | "accepted" | "declined" | "tentative";
export interface Event {
  id: string; title: string; starts_at: string; ends_at: string; all_day: boolean; location: string | null; description: string | null; organizer_id: string;
  visibility: "everyone" | "private"; entity: string | null; record_id: string | null; series_id: string | null; repeat: Repeat | null; reminder_minutes: number | null; created_at: string; updated_at: string;
}
export interface Attendee { user_id: string; name: string; status: Attendance }
export interface EventView extends Event { organizer_name: string; attendees: Attendee[] }

const friendly = (err: unknown): never => {
  if (pgCode(err) === "23514") throw new UserError("A meeting can't end before it starts.");
  throw err;
};

const stamp = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a date and time.");
const eventInput = z.object({
  title: z.string().trim().min(1, "Give the meeting a title.").max(160),
  startsAt: stamp,
  endsAt: stamp,
  allDay: z.boolean().optional(),
  location: z.string().trim().max(200).optional().transform((v) => (v === undefined ? undefined : v || null)),
  description: z.string().trim().max(2000).optional().transform((v) => (v === undefined ? undefined : v || null)),
  visibility: z.enum(["everyone", "private"]).optional(),
  attendeeIds: z.array(uuid()).max(100).optional(),
  entity: z.string().trim().max(80).optional().transform((v) => (v === undefined ? undefined : v || null)),
  recordId: z.union([uuid(), z.literal(""), z.null()]).transform((v) => v || null).optional(),
  /** Mail the people this many minutes before it starts (5 minutes to a week). Empty: no reminder. */
  reminderMinutes: z.union([z.literal(""), z.null(), z.coerce.number().int().min(5, "A reminder is at least 5 minutes before.").max(10080, "A reminder is at most a week before.")]).transform((v) => (v === "" || v === null ? null : v)).optional(),
  /** Make the meeting repeat. It ends on the date given, or after the number of times, whichever comes first (at most 60 meetings). */
  repeat: z.object({
    every: z.enum(["daily", "weekly", "biweekly", "monthly"], { message: "Choose how often it repeats." }),
    until: z.union([z.literal(""), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the last day as a date.")]).transform((v) => v || null).optional(),
    count: z.union([z.literal(""), z.null(), z.coerce.number().int().min(2, "A repeating meeting happens at least twice.").max(60, "A series holds at most 60 meetings.")]).transform((v) => v || null).optional(),
  }).optional(),
});
export type EventInput = z.input<typeof eventInput>;

const when = (iso: string, allDay: boolean) => (allDay ? iso.slice(0, 10) : new Date(iso).toISOString().replace("T", " ").slice(0, 16) + " UTC");

/** People invited get a message; the organiser is always on the list and has already said yes. */
async function setAttendeesTx(tx: Tx, ctx: Ctx, ev: Event, ids: string[], notify: boolean, series?: { every: Repeat; count: number }): Promise<void> {
  const wanted = [...new Set([ev.organizer_id, ...ids])];
  const valid = (await tx.query("SELECT id, email, name FROM app_user WHERE id = ANY($1::uuid[]) AND is_active", [wanted])).rows as { id: string; email: string; name: string }[];
  if (valid.length !== wanted.length) throw new UserError("One of the people invited isn't available.");
  const existing = new Set((await tx.query("SELECT user_id FROM cal_attendee WHERE event_id = $1", [ev.id])).rows.map((r) => r.user_id as string));
  await tx.query("DELETE FROM cal_attendee WHERE event_id = $1 AND user_id <> ALL($2::uuid[])", [ev.id, wanted]);
  for (const u of valid) {
    if (existing.has(u.id)) continue;
    await tx.query("INSERT INTO cal_attendee (tenant_id, event_id, user_id, status) VALUES ($1,$2,$3,$4)", [ctx.tenantId, ev.id, u.id, u.id === ev.organizer_id ? "accepted" : "invited"]);
    if (notify && u.id !== ev.organizer_id && u.email) {
      await queueMail(tx, ctx.tenantId, { to: u.email, subject: `Invitation: ${ev.title}`, text: `You are invited to "${ev.title}" on ${when(ev.starts_at, ev.all_day)}${ev.location ? ` at ${ev.location}` : ""}.${series ? ` It repeats ${series.every} (${series.count} meetings).` : ""}\n\nOpen the calendar to accept or decline.` });
    }
  }
}

const STEP: Record<Repeat, string> = { daily: "make_interval(days => n.n)", weekly: "make_interval(weeks => n.n)", biweekly: "make_interval(weeks => 2 * n.n)", monthly: "make_interval(months => n.n)" };

/** The start times of a series: the first, then every step until the end date or the count runs out. Never more than 60. */
async function occurrencesTx(tx: Tx, startsAt: string, every: Repeat, until: string | null, count: number | null): Promise<string[]> {
  if (!until && !count) throw new UserError("Say when the repeating ends: a last day or a number of meetings.");
  const max = Math.min(count ?? 60, 60);
  const { rows } = await tx.query(
    `SELECT ($1::timestamptz + ${STEP[every]})::text AS at FROM generate_series(0, $2::int - 1) AS n(n)
      WHERE $3::date IS NULL OR ($1::timestamptz + ${STEP[every]})::date <= $3::date ORDER BY n.n`,
    [startsAt, max, until],
  );
  return rows.map((r) => r.at as string);
}

export async function createEvent(ctx: Ctx, raw: EventInput): Promise<Event> {
  const d = check(eventInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const base = {
      title: d.title, all_day: d.allDay ?? false, location: d.location ?? null, description: d.description ?? null,
      organizer_id: ctx.userId, visibility: d.visibility ?? "everyone", entity: d.entity ?? null, record_id: d.recordId ?? null, reminder_minutes: d.reminderMinutes ?? null,
    };
    if (!d.repeat) {
      const ev = await insertRow<Event>(tx, ctx, catalogue, EVENT, { ...base, starts_at: d.startsAt, ends_at: d.endsAt });
      await setAttendeesTx(tx, ctx, ev, d.attendeeIds ?? [], true);
      return ev;
    }
    const starts = await occurrencesTx(tx, d.startsAt, d.repeat.every, d.repeat.until ?? null, d.repeat.count ?? null);
    if (starts.length < 2) throw new UserError("That makes only one meeting. Pick a later last day, or don't repeat it.");
    const length = (await tx.query("SELECT ($2::timestamptz - $1::timestamptz)::text AS d", [d.startsAt, d.endsAt])).rows[0].d as string;
    const series = (await tx.query("SELECT gen_random_uuid() AS id")).rows[0].id as string;
    let first: Event | undefined;
    for (const [i, at] of starts.entries()) {
      const end = (await tx.query("SELECT ($1::timestamptz + $2::interval)::text AS e", [at, length])).rows[0].e as string;
      const ev = await insertRow<Event>(tx, ctx, catalogue, EVENT, { ...base, starts_at: at, ends_at: end, series_id: series, repeat: d.repeat.every });
      // One invitation for the whole series, not one per meeting.
      await setAttendeesTx(tx, ctx, ev, d.attendeeIds ?? [], i === 0, i === 0 ? { every: d.repeat.every, count: starts.length } : undefined);
      first ??= ev;
    }
    return first!;
  }).catch(friendly);
}

/** `following` reaches this meeting and every later one of its series; `one` (the default) only this one. */
export type Scope = "one" | "following";

async function targetsTx(tx: Tx, ctx: Ctx, before: Event, scope: Scope): Promise<Event[]> {
  if (scope === "one" || !before.series_id) return [before];
  const ids = (await tx.query("SELECT id FROM cal_event WHERE series_id = $1 AND starts_at >= $2::timestamptz ORDER BY starts_at", [before.series_id, before.starts_at])).rows.map((r) => r.id as string);
  const out: Event[] = [];
  for (const id of ids) out.push(await getRow<Event>(tx, ctx, catalogue, EVENT, id)); // each one is checked for access as well
  return out;
}

export async function updateEvent(ctx: Ctx, id: string, raw: Partial<EventInput>, scope: Scope = "one"): Promise<Event> {
  const d = check(eventInput.partial().omit({ repeat: true }), raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    const before = await getRow<Event>(tx, ctx, catalogue, EVENT, id);
    const targets = await targetsTx(tx, ctx, before, scope);
    // Moving the first meeting moves the later ones by the same amount, so a weekly meeting stays weekly.
    const shift = async (at: string | undefined, was: string): Promise<string | null> => (at === undefined ? null : ((await tx.query("SELECT ($1::timestamptz - $2::timestamptz)::text AS d", [at, was])).rows[0].d as string));
    const startShift = await shift(d.startsAt, before.starts_at);
    const endShift = await shift(d.endsAt, before.ends_at);
    let result = before;
    for (const [i, t] of targets.entries()) {
      const patch: Record<string, unknown> = {};
      if (d.title !== undefined) patch.title = d.title;
      if (startShift !== null) patch.starts_at = (await tx.query("SELECT ($1::timestamptz + $2::interval)::text AS at", [t.starts_at, startShift])).rows[0].at;
      if (endShift !== null) patch.ends_at = (await tx.query("SELECT ($1::timestamptz + $2::interval)::text AS at", [t.ends_at, endShift])).rows[0].at;
      if (d.allDay !== undefined) patch.all_day = d.allDay;
      if (d.location !== undefined) patch.location = d.location;
      if (d.description !== undefined) patch.description = d.description;
      if (d.visibility !== undefined) patch.visibility = d.visibility;
      if (d.reminderMinutes !== undefined) { patch.reminder_minutes = d.reminderMinutes; patch.reminded_at = null; }
      // A moved meeting is reminded about again at its new time.
      if (startShift !== null && startShift !== "00:00:00") patch.reminded_at = null;
      const ev = Object.keys(patch).length ? await updateRow<Event>(tx, ctx, catalogue, EVENT, t.id, patch) : t;
      if (d.attendeeIds) await setAttendeesTx(tx, ctx, ev, d.attendeeIds, i === 0);
      if (i === 0) result = ev;
    }
    return result;
  }).catch(friendly);
}

/** Remove a meeting, or (`following`) this one and the rest of its series. */
export async function deleteEvent(ctx: Ctx, id: string, scope: Scope = "one"): Promise<number> {
  return withTenant(ctx.tenantId, async (tx) => {
    const before = await getRow<Event>(tx, ctx, catalogue, EVENT, id);
    const targets = await targetsTx(tx, ctx, before, scope);
    for (const t of targets) await deleteRow(tx, ctx, catalogue, EVENT, t.id);
    return targets.length;
  });
}

/** An invited person answers. Only people on the list can answer, and only for themselves. */
export async function respond(ctx: Ctx, eventId: string, status: Exclude<Attendance, "invited">): Promise<void> {
  if (!["accepted", "declined", "tentative"].includes(status)) throw new UserError("Choose accept, decline or maybe.");
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EVENT, "read");
    const r = await tx.query("UPDATE cal_attendee SET status = $3 WHERE event_id = $1 AND user_id = $2 RETURNING 1", [eventId, ctx.userId, status]);
    if (r.rowCount !== 1) throw new UserError("You are not invited to this meeting.");
  });
}

const SELECT = `SELECT e.id, e.title, e.starts_at::text, e.ends_at::text, e.all_day, e.location, e.description, e.organizer_id, e.visibility, e.entity, e.record_id, e.series_id, e.repeat, e.reminder_minutes, e.created_at::text, e.updated_at::text, o.name AS organizer_name`;

async function attendeesOf(tx: Tx, ids: string[]): Promise<Map<string, Attendee[]>> {
  const out = new Map<string, Attendee[]>();
  if (!ids.length) return out;
  const { rows } = await tx.query("SELECT a.event_id, a.user_id, u.name, a.status FROM cal_attendee a JOIN app_user u ON u.id = a.user_id WHERE a.event_id = ANY($1::uuid[]) ORDER BY u.name", [ids]);
  for (const r of rows) out.set(r.event_id, [...(out.get(r.event_id) ?? []), { user_id: r.user_id, name: r.name, status: r.status }]);
  return out;
}

/**
 * Meetings that overlap a period. A person sees shared meetings, ones they organise, and ones they are invited to even when private.
 * `mine` keeps only meetings they organise or are invited to and have not declined.
 */
export async function listEvents(ctx: Ctx, f: { from?: string; to?: string; mine?: boolean; entity?: string; recordId?: string } = {}): Promise<EventView[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EVENT, "read");
    const scope = await scopedWhere(tx, ctx, catalogue, EVENT, "read");
    const params: unknown[] = [...scope.params];
    const me = `$${params.push(ctx.userId)}`;
    const w: string[] = [`(e.id IN (SELECT id FROM cal_event WHERE ${scope.sql}) OR EXISTS (SELECT 1 FROM cal_attendee x WHERE x.event_id = e.id AND x.user_id = ${me}))`];
    if (f.from) w.push(`e.ends_at >= $${params.push(f.from)}::timestamptz`);
    if (f.to) w.push(`e.starts_at < $${params.push(f.to)}::timestamptz`);
    if (f.mine) w.push(`(e.organizer_id = ${me} OR EXISTS (SELECT 1 FROM cal_attendee x WHERE x.event_id = e.id AND x.user_id = ${me} AND x.status <> 'declined'))`);
    if (f.entity && f.recordId) w.push(`e.entity = $${params.push(f.entity)} AND e.record_id = $${params.push(f.recordId)}`);
    const { rows } = await tx.query(`${SELECT} FROM cal_event e JOIN app_user o ON o.id = e.organizer_id WHERE ${w.join(" AND ")} ORDER BY e.starts_at, e.id LIMIT 500`, params);
    const att = await attendeesOf(tx, rows.map((r) => r.id as string));
    return rows.map((r) => ({ ...r, attendees: att.get(r.id) ?? [] })) as EventView[];
  });
}

export async function getEvent(ctx: Ctx, id: string): Promise<EventView> {
  const rows = await listEvents(ctx, {});
  const e = rows.find((x) => x.id === id);
  if (!e) throw new UserError("That meeting isn't available.");
  return e;
}

/** Who among these people already has a meeting that overlaps the period. Says who is busy, not what with. */
export async function busyPeople(ctx: Ctx, userIds: string[], startsAt: string, endsAt: string, exceptId?: string): Promise<{ user_id: string; name: string }[]> {
  if (!userIds.length) return [];
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EVENT, "read");
    const { rows } = await tx.query(
      `SELECT DISTINCT u.id AS user_id, u.name FROM cal_attendee a JOIN cal_event e ON e.id = a.event_id JOIN app_user u ON u.id = a.user_id
        WHERE a.user_id = ANY($1::uuid[]) AND a.status <> 'declined' AND ($4::uuid IS NULL OR e.id <> $4) AND NOT e.all_day AND tstzrange(e.starts_at, e.ends_at) && tstzrange($2::timestamptz, $3::timestamptz) ORDER BY u.name`,
      [userIds, startsAt, endsAt, exceptId ?? null],
    );
    return rows as { user_id: string; name: string }[];
  });
}

/** Colleagues who can be invited: active people of the company. */
export async function listColleagues(ctx: Ctx): Promise<{ id: string; name: string }[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EVENT, "read");
    return (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows as { id: string; name: string }[];
  });
}

/**
 * Mail everyone who has not declined a meeting that is within its reminder time, once. A meeting that already started more than an hour ago
 * is skipped (a reminder that late is noise), so switching the job on late does not mail about the past.
 */
export async function sendDueReminders(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const due = (await tx.query(
      `UPDATE cal_event SET reminded_at = now()
        WHERE reminder_minutes IS NOT NULL AND reminded_at IS NULL AND starts_at - make_interval(mins => reminder_minutes) <= now() AND starts_at > now()
        RETURNING id, title, starts_at::text, all_day, location`,
    )).rows as { id: string; title: string; starts_at: string; all_day: boolean; location: string | null }[];
    for (const ev of due) {
      const people = (await tx.query("SELECT u.email FROM cal_attendee a JOIN app_user u ON u.id = a.user_id AND u.is_active WHERE a.event_id = $1 AND a.status <> 'declined'", [ev.id])).rows as { email: string }[];
      for (const p of people) if (p.email) await queueMail(tx, tenantId, { to: p.email, subject: `Reminder: ${ev.title}`, text: `"${ev.title}" starts on ${when(ev.starts_at, ev.all_day)}${ev.location ? ` at ${ev.location}` : ""}.` });
    }
    return due.length;
  });
}
