import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check, uuid } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { queueMail } from "@/platform/mail/outbox";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { googleBusy, googleCreateEvent, googleDeleteEvent, type Fetcher } from "./google";

const TYPE = "appointments.type";
const BOOKING = "appointments.booking";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface Hours { weekday: number; start: string; end: string }
export interface ApptType {
  id: string; name: string; slug: string; description: string | null; location: string | null; staff_id: string; staff_name: string; duration_minutes: number; buffer_minutes: number;
  min_notice_hours: number; max_days_ahead: number; timezone: string; is_active: boolean; add_meet: boolean; hours: Hours[];
}
export interface Booking { id: string; type_id: string; type_name: string; name: string; email: string; phone: string | null; note: string | null; starts_at: string; ends_at: string; status: "confirmed" | "cancelled"; staff_name: string; meet_url: string | null; google_event_id: string | null }

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That web address is already used by another kind of appointment.");
  throw err;
};

// ---------------------------------------------------------------- setup (staff)

const typeInput = z.object({
  id: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  name: z.string().trim().min(1, "Give it a name.").max(100),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,60}$/, "Use lower-case letters, digits and dashes for the web address."),
  description: z.string().trim().max(1000).optional().transform((v) => v || null),
  location: z.string().trim().max(200).optional().transform((v) => v || null),
  staffId: uuid("Choose who takes the appointments."),
  durationMinutes: z.coerce.number().int().min(5, "At least 5 minutes.").max(480, "At most 8 hours."),
  bufferMinutes: z.coerce.number().int().min(0).max(240).default(0),
  minNoticeHours: z.coerce.number().int().min(0).max(720).default(4),
  maxDaysAhead: z.coerce.number().int().min(1).max(365).default(30),
  timezone: z.string().trim().min(1).default("Asia/Dhaka"),
  isActive: z.boolean().default(true),
  addMeet: z.boolean().default(false),
  hours: z.array(z.object({ weekday: z.coerce.number().int().min(0).max(6), start: z.string().regex(TIME, "Enter times like 09:00."), end: z.string().regex(TIME, "Enter times like 17:00.") })).max(60).default([]),
});
export type TypeInput = z.input<typeof typeInput>;

const HOURS_SQL = "COALESCE((SELECT json_agg(json_build_object('weekday', h.weekday, 'start', to_char(h.start_time, 'HH24:MI'), 'end', to_char(h.end_time, 'HH24:MI')) ORDER BY h.weekday, h.start_time) FROM appt_hours h WHERE h.type_id = t.id), '[]'::json) AS hours";
const TYPE_SELECT = `SELECT t.id, t.name, t.slug, t.description, t.location, t.staff_id, u.name AS staff_name, t.duration_minutes, t.buffer_minutes, t.min_notice_hours, t.max_days_ahead, t.timezone, t.is_active, t.add_meet, ${HOURS_SQL}
                       FROM appt_type t JOIN app_user u ON u.id = t.staff_id`;

export async function listTypes(ctx: Ctx, includeInactive = false): Promise<ApptType[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "read");
    return (await tx.query(`${TYPE_SELECT} WHERE ($1::boolean OR t.is_active) ORDER BY t.name`, [includeInactive])).rows as ApptType[];
  });
}

/** Add or change a kind of appointment and replace its weekly hours. Several windows on one day are fine, overlapping ones are not. */
export async function saveType(ctx: Ctx, raw: TypeInput): Promise<ApptType> {
  const d = check(typeInput, raw, UserError);
  const sorted = [...d.hours].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
  for (const [i, h] of sorted.entries()) {
    if (h.end <= h.start) throw new UserError("Each window must end after it starts.");
    const next = sorted[i + 1];
    if (next && next.weekday === h.weekday && next.start < h.end) throw new UserError("Two windows on the same day overlap.");
  }
  const id = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, d.id ? "write" : "create");
    if (!(await tx.query("SELECT 1 FROM pg_timezone_names WHERE name = $1", [d.timezone])).rowCount) throw new UserError("That time zone isn't known. Use a name like Asia/Dhaka.");
    if (!(await tx.query("SELECT 1 FROM app_user WHERE id = $1 AND is_active", [d.staffId])).rowCount) throw new UserError("That person isn't available.");
    let typeId = d.id;
    if (typeId) {
      await tx.query(
        "UPDATE appt_type SET name=$2, slug=$3, description=$4, location=$5, staff_id=$6, duration_minutes=$7, buffer_minutes=$8, min_notice_hours=$9, max_days_ahead=$10, timezone=$11, is_active=$12, add_meet=$13 WHERE id = $1",
        [typeId, d.name, d.slug, d.description, d.location, d.staffId, d.durationMinutes, d.bufferMinutes, d.minNoticeHours, d.maxDaysAhead, d.timezone, d.isActive, d.addMeet],
      );
    } else {
      typeId = (await tx.query(
        "INSERT INTO appt_type (tenant_id, name, slug, description, location, staff_id, duration_minutes, buffer_minutes, min_notice_hours, max_days_ahead, timezone, is_active, add_meet) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",
        [ctx.tenantId, d.name, d.slug, d.description, d.location, d.staffId, d.durationMinutes, d.bufferMinutes, d.minNoticeHours, d.maxDaysAhead, d.timezone, d.isActive, d.addMeet],
      )).rows[0].id as string;
    }
    await tx.query("DELETE FROM appt_hours WHERE type_id = $1", [typeId]);
    for (const h of sorted) await tx.query("INSERT INTO appt_hours (tenant_id, type_id, weekday, start_time, end_time) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, typeId, h.weekday, h.start, h.end]);
    return typeId!;
  }).catch(friendly);
  return (await listTypes(ctx, true)).find((t) => t.id === id)!;
}

export async function deleteType(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "delete");
    if ((await tx.query("SELECT 1 FROM appt_booking WHERE type_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("This kind has bookings. Switch it off instead.");
    await tx.query("DELETE FROM appt_type WHERE id = $1", [id]);
  });
}

export async function listBookings(ctx: Ctx, f: { upcoming?: boolean; typeId?: string; limit?: number } = {}): Promise<Booking[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOOKING, "read");
    const params: unknown[] = [];
    const w = ["TRUE"];
    if (f.upcoming) w.push("b.ends_at >= now()");
    if (f.typeId) w.push(`b.type_id = $${params.push(f.typeId)}`);
    return (await tx.query(
      `SELECT b.id, b.type_id, t.name AS type_name, b.name, b.email, b.phone, b.note, b.starts_at::text, b.ends_at::text, b.status, u.name AS staff_name, b.meet_url, b.google_event_id
         FROM appt_booking b JOIN appt_type t ON t.id = b.type_id JOIN app_user u ON u.id = t.staff_id WHERE ${w.join(" AND ")} ORDER BY b.starts_at ${f.upcoming ? "" : "DESC"} LIMIT ${Math.min(f.limit ?? 200, 500)}`, params,
    )).rows as Booking[];
  });
}

// ---------------------------------------------------------------- free slots

export interface Slot { starts_at: string; ends_at: string }

/**
 * The times still free for a kind of appointment on one day of its clock: inside the weekly hours, far enough ahead and not too far, not
 * overlapping a meeting the staff member has not declined, and not the same moment as a confirmed booking. Each slot is the length of the
 * appointment; the buffer is kept free after it.
 */
async function freeSlotsTx(tx: Tx, typeId: string, day: string, busy: [string, string][] = []): Promise<Slot[]> {
  const t = (await tx.query("SELECT staff_id, duration_minutes, buffer_minutes, min_notice_hours, max_days_ahead, timezone FROM appt_type WHERE id = $1 AND is_active", [typeId])).rows[0];
  if (!t) return [];
  const { rows } = await tx.query(
    `WITH win AS (
       SELECT h.start_time, h.end_time FROM appt_hours h WHERE h.type_id = $1 AND h.weekday = extract(dow FROM $2::date)::int
     ), cand AS (
       SELECT (($2::date + w.start_time + (n.n * ($3::int + $4::int)) * interval '1 minute') AT TIME ZONE $5) AS starts,
              (($2::date + w.start_time + (n.n * ($3::int + $4::int) + $3::int) * interval '1 minute') AT TIME ZONE $5) AS ends,
              (($2::date + w.start_time + (n.n * ($3::int + $4::int) + $3::int) * interval '1 minute')) AS local_end, w.end_time
         FROM win w CROSS JOIN generate_series(0, 300) AS n(n)
     )
     SELECT c.starts::text AS starts_at, c.ends::text AS ends_at FROM cand c
      WHERE c.local_end <= $2::date + c.end_time
        AND c.starts >= now() + make_interval(hours => $6::int)
        AND c.starts < now() + make_interval(days => $7::int + 1)
        AND $2::date <= ((now() AT TIME ZONE $5)::date + $7::int)
        AND NOT EXISTS (SELECT 1 FROM cal_attendee a JOIN cal_event e ON e.id = a.event_id
                         WHERE a.user_id = $8 AND a.status <> 'declined' AND NOT e.all_day AND tstzrange(e.starts_at, e.ends_at) && tstzrange(c.starts, c.ends + make_interval(mins => $4::int)))
        AND NOT EXISTS (SELECT 1 FROM appt_booking b WHERE b.type_id = $1 AND b.status = 'confirmed' AND b.starts_at = c.starts)
      ORDER BY c.starts`,
    [typeId, day, t.duration_minutes, t.buffer_minutes, t.timezone, t.min_notice_hours, t.max_days_ahead, t.staff_id],
  );
  if (!busy.length) return rows as Slot[];
  const gap = t.buffer_minutes * 60_000;
  const spans = busy.map(([a, b]) => [Date.parse(a), Date.parse(b)] as const);
  return (rows as Slot[]).filter((r) => !spans.some(([a, b]) => Date.parse(r.starts_at) < b && Date.parse(r.ends_at) + gap > a));
}

/** What the staff member's Google Calendar already holds on one day of the kind's clock (nothing when not connected or unreachable). */
async function busyOn(tenantId: string, typeId: string, day: string, fetcher?: Fetcher): Promise<[string, string][]> {
  const t = await withTenant(tenantId, async (tx) => (await tx.query(
    "SELECT t.staff_id, ($2::date::timestamp AT TIME ZONE t.timezone)::text AS from_at, (($2::date + 1)::timestamp AT TIME ZONE t.timezone)::text AS to_at FROM appt_type t WHERE t.id = $1 AND t.is_active AND EXISTS (SELECT 1 FROM appt_google g WHERE g.user_id = t.staff_id)",
    [typeId, day],
  )).rows[0] as { staff_id: string; from_at: string; to_at: string } | undefined);
  if (!t) return [];
  return googleBusy(tenantId, t.staff_id, new Date(t.from_at).toISOString(), new Date(t.to_at).toISOString(), fetcher);
}

// ---------------------------------------------------------------- public: look up, book, cancel (no sign-in)

function parts(token: string): [string, string] | null {
  const [t, s] = token.split(".");
  return t && s && UUID.test(t) ? [t, s] : null;
}

export interface PublicType { id: string; company: string; name: string; description: string | null; location: string | null; duration_minutes: number; timezone: string; max_days_ahead: number; staff_name: string }

/** The kind of appointment behind a public address, or nothing for a wrong or switched-off one. */
export async function publicType(tenantId: string | null, slug: string): Promise<PublicType | null> {
  if (!tenantId) return null;
  return withTenant(tenantId, async (tx) => {
    const r = (await tx.query(
      "SELECT t.id, (SELECT name FROM tenant) AS company, t.name, t.description, t.location, t.duration_minutes, t.timezone, t.max_days_ahead, u.name AS staff_name FROM appt_type t JOIN app_user u ON u.id = t.staff_id WHERE t.slug = $1 AND t.is_active",
      [slug],
    )).rows[0];
    return (r as PublicType | undefined) ?? null;
  });
}

/** Free slots on one day, as the visitor would be offered them. */
export async function publicSlots(tenantId: string, typeId: string, day: string, fetcher?: Fetcher): Promise<Slot[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return [];
  const busy = await busyOn(tenantId, typeId, day, fetcher);
  return withTenant(tenantId, (tx) => freeSlotsTx(tx, typeId, day, busy));
}

const bookInput = z.object({
  startsAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Choose a time."),
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email: z.string().trim().max(200).refine((v) => EMAIL.test(v), "Enter a valid email address."),
  phone: z.string().trim().max(40).optional().transform((v) => v || null),
  note: z.string().trim().max(1000).optional().transform((v) => v || null),
});

/**
 * A visitor takes a slot. The slot is checked again inside the booking (someone may have taken it a moment ago), the meeting is put on the staff
 * member's calendar, and both sides are emailed; the visitor's mail carries a private link to cancel.
 */
export async function bookSlot(tenantId: string, typeId: string, raw: z.input<typeof bookInput>, baseUrl: string, fetcher?: Fetcher): Promise<{ token: string; starts_at: string }> {
  const d = check(bookInput, raw, UserError);
  const secret = randomBytes(24).toString("base64url");
  const starts = new Date(d.startsAt).toISOString();
  const dayOf = await withTenant(tenantId, async (tx) => (await tx.query("SELECT ($1::timestamptz AT TIME ZONE t.timezone)::date::text AS d FROM appt_type t WHERE t.id = $2 AND t.is_active", [starts, typeId])).rows[0]?.d as string | undefined);
  const busy = dayOf ? await busyOn(tenantId, typeId, dayOf, fetcher) : [];
  const made = await withTenant(tenantId, async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`appt:${typeId}`]);
    const t = (await tx.query("SELECT t.name, t.staff_id, t.duration_minutes, t.location, t.timezone, t.slug, u.email AS staff_email, (SELECT name FROM tenant) AS company, t.add_meet FROM appt_type t JOIN app_user u ON u.id = t.staff_id WHERE t.id = $1 AND t.is_active", [typeId])).rows[0];
    if (!t) throw new UserError("This kind of appointment isn't available.");
    const day = (await tx.query("SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d", [starts, t.timezone])).rows[0].d as string;
    const slot = (await freeSlotsTx(tx, typeId, day, busy)).find((s) => new Date(s.starts_at).toISOString() === starts);
    if (!slot) throw new UserError("Sorry, that time was just taken or is no longer open. Please choose another.");
    const ends = new Date(slot.ends_at).toISOString();
    const ev = (await tx.query(
      "INSERT INTO cal_event (tenant_id, title, starts_at, ends_at, location, description, organizer_id, visibility) VALUES ($1,$2,$3,$4,$5,$6,$7,'private') RETURNING id",
      [tenantId, `${t.name}: ${d.name}`, starts, ends, t.location, [`Booked online by ${d.name} <${d.email}>`, d.phone ? `Phone: ${d.phone}` : null, d.note].filter(Boolean).join("\n"), t.staff_id],
    )).rows[0];
    await tx.query("INSERT INTO cal_attendee (tenant_id, event_id, user_id, status) VALUES ($1,$2,$3,'accepted')", [tenantId, ev.id, t.staff_id]);
    const bookingId = (await tx.query("INSERT INTO appt_booking (tenant_id, type_id, event_id, name, email, phone, note, starts_at, ends_at, token_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id", [tenantId, typeId, ev.id, d.name, d.email, d.phone, d.note, starts, ends, sha256(secret)])).rows[0].id as string;
    const local = (await tx.query("SELECT to_char($1::timestamptz AT TIME ZONE $2, 'Dy DD Mon YYYY HH24:MI') AS w", [starts, t.timezone])).rows[0].w as string;
    await queueMail(tx, tenantId, { to: d.email, subject: `Booked: ${t.name} on ${local}`, text: `Hello ${d.name},\n\nYour ${t.name} with ${t.company} is booked for ${local} (${t.timezone})${t.location ? ` at ${t.location}` : ""}.\n\nNeed to cancel? Use this link:\n${baseUrl}/book/cancel/${tenantId}.${secret}\n` });
    if (t.staff_email) await queueMail(tx, tenantId, { to: t.staff_email as string, subject: `New booking: ${t.name} with ${d.name}`, text: `${d.name} <${d.email}>${d.phone ? `, ${d.phone}` : ""} booked ${t.name} for ${local} (${t.timezone}).${d.note ? `\n\n${d.note}` : ""}` });
    return { bookingId, staffId: t.staff_id as string, title: `${t.name}: ${d.name}`, location: t.location as string | null, meet: t.add_meet as boolean, ends };
  }).catch((e) => {
    // Two people taking one slot in the same instant: the database refuses the second.
    if (uniqueViolation(e) !== null) throw new UserError("Sorry, that time was just taken. Please choose another.");
    throw e;
  });
  // The booking stands whatever Google says: the event (with its invitation and Meet link) is added afterwards.
  const g = await googleCreateEvent(tenantId, made.staffId, {
    title: made.title, description: [`Booked online by ${d.name} <${d.email}>`, d.phone ? `Phone: ${d.phone}` : null, d.note].filter(Boolean).join("\n"), location: made.location,
    startsAt: starts, endsAt: made.ends, guestEmail: d.email, guestName: d.name, meet: made.meet, requestId: made.bookingId,
  }, fetcher);
  if (g) await withTenant(tenantId, (tx) => tx.query("UPDATE appt_booking SET google_event_id = $2, meet_url = $3 WHERE id = $1", [made.bookingId, g.id, g.meetUrl]));
  return { token: `${tenantId}.${secret}`, starts_at: starts };
}

export interface CancelView { company: string; type_name: string; name: string; starts_at: string; timezone: string; status: "confirmed" | "cancelled"; past: boolean }

export async function viewBooking(token: string): Promise<CancelView | null> {
  const p = parts(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const r = (await tx.query(
      "SELECT (SELECT name FROM tenant) AS company, t.name AS type_name, b.name, b.starts_at::text, t.timezone, b.status, (b.starts_at < now()) AS past FROM appt_booking b JOIN appt_type t ON t.id = b.type_id WHERE b.token_hash = $1",
      [sha256(p[1])],
    )).rows[0];
    return (r as CancelView | undefined) ?? null;
  });
}

/** The visitor cancels with their private link. Frees the slot and the staff member's calendar, and tells the staff member. */
export async function cancelWithToken(token: string, fetcher?: Fetcher): Promise<void> {
  const p = parts(token);
  if (!p) throw new UserError("This link isn't valid.");
  const gone = await withTenant(p[0], async (tx) => {
    const b = (await tx.query("SELECT b.id, b.status, b.event_id, b.google_event_id, t.staff_id, b.name, b.starts_at < now() AS past, t.name AS type_name, u.email AS staff_email FROM appt_booking b JOIN appt_type t ON t.id = b.type_id JOIN app_user u ON u.id = t.staff_id WHERE b.token_hash = $1 FOR UPDATE OF b", [sha256(p[1])])).rows[0];
    if (!b) throw new UserError("This link isn't valid.");
    if (b.status === "cancelled") throw new UserError("This booking was already cancelled.");
    if (b.past) throw new UserError("That appointment is in the past.");
    await tx.query("UPDATE appt_booking SET status = 'cancelled', cancelled_at = now(), event_id = NULL WHERE id = $1", [b.id]);
    if (b.event_id) await tx.query("DELETE FROM cal_event WHERE id = $1", [b.event_id]);
    if (b.staff_email) await queueMail(tx, p[0], { to: b.staff_email as string, subject: `Cancelled: ${b.type_name} with ${b.name}`, text: `${b.name} cancelled their ${b.type_name}.` });
    return { eventId: b.google_event_id as string | null, staffId: b.staff_id as string };
  });
  if (gone.eventId) await googleDeleteEvent(p[0], gone.staffId, gone.eventId, fetcher);
}

/** Staff cancel a booking from the app. */
export async function cancelBooking(ctx: Ctx, id: string, fetcher?: Fetcher): Promise<void> {
  const gone = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOOKING, "write");
    const b = (await tx.query("SELECT b.status, b.event_id, b.google_event_id, t.staff_id, b.name, b.email, t.name AS type_name FROM appt_booking b JOIN appt_type t ON t.id = b.type_id WHERE b.id = $1 FOR UPDATE OF b", [id])).rows[0];
    if (!b) throw new UserError("That booking isn't available.");
    if (b.status === "cancelled") throw new UserError("This booking was already cancelled.");
    await tx.query("UPDATE appt_booking SET status = 'cancelled', cancelled_at = now(), event_id = NULL WHERE id = $1", [id]);
    if (b.event_id) await tx.query("DELETE FROM cal_event WHERE id = $1", [b.event_id]);
    await queueMail(tx, ctx.tenantId, { to: b.email as string, subject: `Cancelled: ${b.type_name}`, text: `Hello ${b.name},\n\nWe are sorry: your ${b.type_name} has been cancelled. Please book another time if you still need it.\n` });
    return { eventId: b.google_event_id as string | null, staffId: b.staff_id as string };
  });
  if (gone.eventId) await googleDeleteEvent(ctx.tenantId, gone.staffId, gone.eventId, fetcher);
}
