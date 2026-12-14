import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { queueMail } from "@/platform/mail/outbox";
import { assertCan, can, ForbiddenError, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { googleBusy, googleCreateEvent, googleDeleteEvent, type Fetcher } from "./google";

const TYPE = "appointments.type";
const BOOKING = "appointments.booking";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const PHONE = /^[+\d(][\d\s()+-]{4,30}$/;

export type QuestionKind = "char" | "text" | "phone" | "select" | "radio" | "checkbox";
export const QUESTION_KINDS: QuestionKind[] = ["char", "text", "phone", "select", "radio", "checkbox"];
export type BookingStatus = "pending" | "confirmed" | "cancelled";

export interface Hours { weekday: number; start: string; end: string }
export interface Person { id: string; name: string }
export interface Question { id: string; type_id: string; seq: number; label: string; kind: QuestionKind; options: string[]; required: boolean }
export interface ApptType {
  id: string; name: string; slug: string; description: string | null; location: string | null; staff_id: string; staff_name: string; duration_minutes: number; buffer_minutes: number;
  min_notice_hours: number; max_days_ahead: number; timezone: string; is_active: boolean; add_meet: boolean; hours: Hours[];
  staff: Person[]; intro: string | null; confirmation: string | null; min_cancel_hours: number; assign: "auto" | "visitor"; auto_confirm: boolean; questions: Question[];
  upcoming: number; to_confirm: number;
}
export interface Answer { question: string; answer: string }
export interface Booking {
  id: string; type_id: string; type_name: string; name: string; email: string; phone: string | null; note: string | null; starts_at: string; ends_at: string; status: BookingStatus;
  staff_id: string; staff_name: string; meet_url: string | null; google_event_id: string | null; answers: Answer[]; created_at: string; timezone: string;
}

const friendly = (err: unknown): never => {
  if (uniqueViolation(err) !== null) throw new UserError("That web address is already used by another kind of appointment.");
  throw err;
};
const blankToUndef = z.literal("").transform(() => undefined);

// ---------------------------------------------------------------- setup (staff)

const typeInput = z.object({
  id: z.string().uuid().optional().or(blankToUndef),
  name: z.string().trim().min(1, "Give it a name.").max(100),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,60}$/, "Use lower-case letters, digits and dashes for the web address."),
  description: z.string().trim().max(1000).optional().transform((v) => v || null),
  location: z.string().trim().max(200).optional().transform((v) => v || null),
  // One person (staffId) or several (staffIds); the first is the kind's main contact.
  staffId: z.string().uuid("Choose who takes the appointments.").optional().or(blankToUndef),
  staffIds: z.array(z.string().uuid("Choose who takes the appointments.")).max(30, "At most 30 people.").default([]),
  durationMinutes: z.coerce.number().int().min(5, "At least 5 minutes.").max(480, "At most 8 hours."),
  bufferMinutes: z.coerce.number().int().min(0).max(240).default(0),
  minNoticeHours: z.coerce.number().int().min(0).max(720).default(4),
  maxDaysAhead: z.coerce.number().int().min(1).max(365).default(30),
  minCancelHours: z.coerce.number().int().min(0).max(720).default(1),
  timezone: z.string().trim().min(1).default("Asia/Dhaka"),
  isActive: z.boolean().default(true),
  addMeet: z.boolean().default(false),
  assign: z.enum(["auto", "visitor"]).default("auto"),
  autoConfirm: z.boolean().default(true),
  intro: z.string().trim().max(2000).optional().transform((v) => v || null),
  confirmation: z.string().trim().max(2000).optional().transform((v) => v || null),
  hours: z.array(z.object({ weekday: z.coerce.number().int().min(0).max(6), start: z.string().regex(TIME, "Enter times like 09:00."), end: z.string().regex(TIME, "Enter times like 17:00.") })).max(60).default([]),
});
export type TypeInput = z.input<typeof typeInput>;

const HOURS_SQL = "COALESCE((SELECT json_agg(json_build_object('weekday', h.weekday, 'start', to_char(h.start_time, 'HH24:MI'), 'end', to_char(h.end_time, 'HH24:MI')) ORDER BY h.weekday, h.start_time) FROM appt_hours h WHERE h.type_id = t.id), '[]'::json) AS hours";
const STAFF_SQL = "COALESCE((SELECT json_agg(json_build_object('id', su.id, 'name', su.name) ORDER BY su.id = t.staff_id DESC, su.name) FROM appt_type_staff ts JOIN app_user su ON su.id = ts.user_id WHERE ts.type_id = t.id), '[]'::json) AS staff";
const QUESTIONS_SQL = "COALESCE((SELECT json_agg(json_build_object('id', q.id, 'type_id', q.type_id, 'seq', q.seq, 'label', q.label, 'kind', q.kind, 'options', q.options, 'required', q.required) ORDER BY q.seq, q.label) FROM appt_question q WHERE q.type_id = t.id), '[]'::json) AS questions";
const TYPE_SELECT = `SELECT t.id, t.name, t.slug, t.description, t.location, t.staff_id, u.name AS staff_name, t.duration_minutes, t.buffer_minutes, t.min_notice_hours, t.max_days_ahead, t.timezone, t.is_active, t.add_meet,
                            t.intro, t.confirmation, t.min_cancel_hours, t.assign, t.auto_confirm, ${HOURS_SQL}, ${STAFF_SQL}, ${QUESTIONS_SQL},
                            (SELECT count(*)::int FROM appt_booking b WHERE b.type_id = t.id AND b.status <> 'cancelled' AND b.ends_at >= now()) AS upcoming,
                            (SELECT count(*)::int FROM appt_booking b WHERE b.type_id = t.id AND b.status = 'pending' AND b.ends_at >= now()) AS to_confirm
                       FROM appt_type t JOIN app_user u ON u.id = t.staff_id`;

export interface TypeFilter { includeInactive?: boolean; published?: boolean; mine?: boolean; names?: string[]; staff?: string[] }

export async function listTypes(ctx: Ctx, includeInactive: boolean | TypeFilter = false): Promise<ApptType[]> {
  const f: TypeFilter = typeof includeInactive === "boolean" ? { includeInactive } : includeInactive;
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "read");
    const params: unknown[] = [];
    const w = [f.includeInactive || f.published === false ? "TRUE" : "t.is_active"];
    if (f.published === false) w.push("NOT t.is_active");
    if (f.mine) w.push(`EXISTS (SELECT 1 FROM appt_type_staff ts WHERE ts.type_id = t.id AND ts.user_id = $${params.push(ctx.userId)})`);
    if (f.names?.length) w.push(`t.name ILIKE ANY ($${params.push(f.names.map((n) => `%${n}%`))}::text[])`);
    if (f.staff?.length) w.push(`EXISTS (SELECT 1 FROM appt_type_staff ts JOIN app_user su ON su.id = ts.user_id WHERE ts.type_id = t.id AND su.name ILIKE ANY ($${params.push(f.staff.map((n) => `%${n}%`))}::text[]))`);
    return (await tx.query(`${TYPE_SELECT} WHERE ${w.join(" AND ")} ORDER BY t.name`, params)).rows as ApptType[];
  });
}

export async function getType(ctx: Ctx, id: string): Promise<ApptType> {
  if (!UUID.test(id)) throw new UserError("That kind of appointment isn't available.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "read");
    const r = (await tx.query(`${TYPE_SELECT} WHERE t.id = $1`, [id])).rows[0] as ApptType | undefined;
    if (!r) throw new UserError("That kind of appointment isn't available.");
    return r;
  });
}

/** Add or change a kind of appointment and replace its weekly hours and staff. Several windows on one day are fine, overlapping ones are not. */
export async function saveType(ctx: Ctx, raw: TypeInput): Promise<ApptType> {
  const d = check(typeInput, raw, UserError);
  const staff = [...new Set([...(d.staffId ? [d.staffId] : []), ...d.staffIds])];
  if (!staff.length) throw new UserError("Choose who takes the appointments.");
  const sorted = [...d.hours].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
  for (const [i, h] of sorted.entries()) {
    if (h.end <= h.start) throw new UserError("Each window must end after it starts.");
    const next = sorted[i + 1];
    if (next && next.weekday === h.weekday && next.start < h.end) throw new UserError("Two windows on the same day overlap.");
  }
  const id = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, d.id ? "write" : "create");
    if (!(await tx.query("SELECT 1 FROM pg_timezone_names WHERE name = $1", [d.timezone])).rowCount) throw new UserError("That time zone isn't known. Use a name like Asia/Dhaka.");
    const ok = (await tx.query("SELECT count(*)::int AS n FROM app_user WHERE id = ANY($1::uuid[]) AND is_active", [staff])).rows[0].n as number;
    if (ok !== staff.length) throw new UserError("That person isn't available.");
    const vals = [d.name, d.slug, d.description, d.location, staff[0], d.durationMinutes, d.bufferMinutes, d.minNoticeHours, d.maxDaysAhead, d.timezone, d.isActive, d.addMeet, d.intro, d.confirmation, d.minCancelHours, d.assign, d.autoConfirm];
    let typeId = d.id;
    if (typeId) {
      const n = (await tx.query(
        `UPDATE appt_type SET name=$2, slug=$3, description=$4, location=$5, staff_id=$6, duration_minutes=$7, buffer_minutes=$8, min_notice_hours=$9, max_days_ahead=$10, timezone=$11, is_active=$12, add_meet=$13,
                intro=$14, confirmation=$15, min_cancel_hours=$16, assign=$17, auto_confirm=$18 WHERE id = $1`,
        [typeId, ...vals],
      )).rowCount;
      if (!n) throw new UserError("That kind of appointment isn't available.");
    } else {
      typeId = (await tx.query(
        `INSERT INTO appt_type (tenant_id, name, slug, description, location, staff_id, duration_minutes, buffer_minutes, min_notice_hours, max_days_ahead, timezone, is_active, add_meet, intro, confirmation, min_cancel_hours, assign, auto_confirm)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
        [ctx.tenantId, ...vals],
      )).rows[0].id as string;
    }
    await tx.query("DELETE FROM appt_hours WHERE type_id = $1", [typeId]);
    for (const h of sorted) await tx.query("INSERT INTO appt_hours (tenant_id, type_id, weekday, start_time, end_time) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, typeId, h.weekday, h.start, h.end]);
    await tx.query("DELETE FROM appt_type_staff WHERE type_id = $1 AND user_id <> ALL($2::uuid[])", [typeId, staff]);
    await tx.query("INSERT INTO appt_type_staff (tenant_id, type_id, user_id) SELECT $1, $2, x FROM unnest($3::uuid[]) AS x ON CONFLICT DO NOTHING", [ctx.tenantId, typeId, staff]);
    return typeId!;
  }).catch(friendly);
  return getType(ctx, id);
}

/** The active users who can take appointments, for the staff pickers. */
export async function listStaffChoices(ctx: Ctx): Promise<Person[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "read");
    return (await tx.query("SELECT id, name FROM app_user WHERE is_active ORDER BY name")).rows as Person[];
  });
}

/** Open or close a kind for booking without touching the rest of it. */
export async function setTypeActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "write");
    await tx.query("UPDATE appt_type SET is_active = $2 WHERE id = $1", [id, active]);
  });
}

export async function deleteType(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "delete");
    if ((await tx.query("SELECT 1 FROM appt_booking WHERE type_id = $1 LIMIT 1", [id])).rowCount) throw new UserError("This kind has bookings. Switch it off instead.");
    await tx.query("DELETE FROM appt_type WHERE id = $1", [id]);
  });
}

// ---------------------------------------------------------------- questions

const questionInput = z.object({
  id: z.string().uuid().optional().or(blankToUndef),
  typeId: z.string().uuid("Choose a kind of appointment."),
  label: z.string().trim().min(1, "Write the question.").max(200),
  kind: z.enum(["char", "text", "phone", "select", "radio", "checkbox"]).default("char"),
  // Choices as a list or one per line.
  options: z.union([z.array(z.string()), z.string()]).default([]).transform((v) => (Array.isArray(v) ? v : v.split("\n")).map((x) => x.trim()).filter(Boolean)),
  required: z.boolean().default(false),
  seq: z.coerce.number().int().min(0).max(1000).optional(),
});
export type QuestionInput = z.input<typeof questionInput>;

export async function saveQuestion(ctx: Ctx, raw: QuestionInput): Promise<Question> {
  const d = check(questionInput, raw, UserError);
  const choices = ["select", "radio", "checkbox"].includes(d.kind);
  const options = choices ? [...new Set(d.options)] : [];
  if (choices && !options.length) throw new UserError("Add the answers to choose from, one per line.");
  if (options.length > 30 || options.some((o) => o.length > 100)) throw new UserError("At most 30 answers of up to 100 characters.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "write");
    if (!(await tx.query("SELECT 1 FROM appt_type WHERE id = $1", [d.typeId])).rowCount) throw new UserError("That kind of appointment isn't available.");
    const r = d.id
      ? (await tx.query("UPDATE appt_question SET label=$3, kind=$4, options=$5, required=$6, seq=COALESCE($7, seq) WHERE id=$1 AND type_id=$2 RETURNING *", [d.id, d.typeId, d.label, d.kind, options, d.required, d.seq ?? null])).rows[0]
      : (await tx.query(
        "INSERT INTO appt_question (tenant_id, type_id, label, kind, options, required, seq) VALUES ($1,$2,$3,$4,$5,$6, COALESCE($7, (SELECT COALESCE(max(seq), 0) + 1 FROM appt_question WHERE type_id = $2))) RETURNING *",
        [ctx.tenantId, d.typeId, d.label, d.kind, options, d.required, d.seq ?? null],
      )).rows[0];
    if (!r) throw new UserError("That question isn't available.");
    return r as Question;
  });
}

/** Removing a question keeps the answers already given: bookings store them as asked. */
export async function deleteQuestion(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "write");
    await tx.query("DELETE FROM appt_question WHERE id = $1", [id]);
  });
}

/** Check the visitor's answers against the kind's questions and keep them as text, in question order. */
function answersFor(questions: Question[], given: Record<string, string | string[] | undefined>): Answer[] {
  const out: Answer[] = [];
  for (const q of questions) {
    const raw = given[q.id];
    const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map((x) => String(x).trim()).filter(Boolean);
    if (!list.length) {
      if (q.required) throw new UserError(`Please answer: ${q.label}`);
      continue;
    }
    if (q.kind === "checkbox") {
      if (list.some((x) => !q.options.includes(x))) throw new UserError(`Choose from the answers given: ${q.label}`);
      out.push({ question: q.label, answer: [...new Set(list)].join(", ") });
      continue;
    }
    const v = list[0]!;
    if ((q.kind === "select" || q.kind === "radio") && !q.options.includes(v)) throw new UserError(`Choose from the answers given: ${q.label}`);
    if (q.kind === "phone" && !PHONE.test(v)) throw new UserError(`Enter a phone number: ${q.label}`);
    if (v.length > (q.kind === "text" ? 2000 : 200)) throw new UserError(`That answer is too long: ${q.label}`);
    out.push({ question: q.label, answer: v });
  }
  return out;
}

// ---------------------------------------------------------------- closing days

export interface Closing { id: string; date_from: string; date_to: string; reason: string }

export async function listClosings(ctx: Ctx, opts: { past?: boolean } = {}): Promise<Closing[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "read");
    return (await tx.query(
      "SELECT id, date_from::text, date_to::text, reason FROM appt_closing WHERE $1::boolean OR date_to >= current_date ORDER BY date_from",
      [opts.past ?? false],
    )).rows as Closing[];
  });
}

const closingInput = z.object({
  dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the first day."),
  dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(blankToUndef),
  reason: z.string().trim().min(1, "Say why, for example Eid holiday.").max(200),
});

export async function addClosing(ctx: Ctx, raw: z.input<typeof closingInput>): Promise<Closing> {
  const d = check(closingInput, raw, UserError);
  const to = d.dateTo ?? d.dateFrom;
  if (to < d.dateFrom) throw new UserError("The last day can't be before the first.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "write");
    return (await tx.query("INSERT INTO appt_closing (tenant_id, date_from, date_to, reason) VALUES ($1,$2,$3,$4) RETURNING id, date_from::text, date_to::text, reason", [ctx.tenantId, d.dateFrom, to, d.reason])).rows[0] as Closing;
  });
}

export async function deleteClosing(ctx: Ctx, id: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "write");
    await tx.query("DELETE FROM appt_closing WHERE id = $1", [id]);
  });
}

// ---------------------------------------------------------------- bookings (staff)

export interface BookingFilter {
  upcoming?: boolean; typeId?: string; limit?: number; statuses?: BookingStatus[]; mine?: boolean;
  types?: string[]; staff?: string[]; customers?: string[]; from?: string; to?: string;
}

const BOOKING_SELECT = `SELECT b.id, b.type_id, t.name AS type_name, b.name, b.email, b.phone, b.note, b.starts_at::text, b.ends_at::text, b.status, b.staff_id, u.name AS staff_name, b.meet_url, b.google_event_id, b.answers, b.created_at::text, t.timezone
                          FROM appt_booking b JOIN appt_type t ON t.id = b.type_id JOIN app_user u ON u.id = b.staff_id`;

export async function listBookings(ctx: Ctx, f: BookingFilter = {}): Promise<Booking[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOOKING, "read");
    const params: unknown[] = [];
    const w = ["TRUE"];
    const like = (xs: string[]) => `$${params.push(xs.map((x) => `%${x}%`))}::text[]`;
    if (f.upcoming) w.push("b.ends_at >= now()");
    if (f.typeId) w.push(`b.type_id = $${params.push(f.typeId)}`);
    if (f.statuses?.length) w.push(`b.status = ANY($${params.push(f.statuses)}::text[])`);
    if (f.mine) w.push(`b.staff_id = $${params.push(ctx.userId)}`);
    if (f.types?.length) w.push(`t.name ILIKE ANY (${like(f.types)})`);
    if (f.staff?.length) w.push(`u.name ILIKE ANY (${like(f.staff)})`);
    if (f.customers?.length) { const p = like(f.customers); w.push(`(b.name ILIKE ANY (${p}) OR b.email ILIKE ANY (${p}))`); }
    if (f.from) w.push(`b.starts_at >= $${params.push(f.from)}::timestamptz`);
    if (f.to) w.push(`b.starts_at < $${params.push(f.to)}::timestamptz`);
    return (await tx.query(`${BOOKING_SELECT} WHERE ${w.join(" AND ")} ORDER BY b.starts_at ${f.upcoming ? "" : "DESC"} LIMIT ${Math.min(f.limit ?? 200, 500)}`, params)).rows as Booking[];
  });
}

export async function getBooking(ctx: Ctx, id: string): Promise<Booking> {
  if (!UUID.test(id)) throw new UserError("That booking isn't available.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOOKING, "read");
    const r = (await tx.query(`${BOOKING_SELECT} WHERE b.id = $1`, [id])).rows[0] as Booking | undefined;
    if (!r) throw new UserError("That booking isn't available.");
    return r;
  });
}

export interface AnswerRow { booking_id: string; name: string; starts_at: string; type_name: string; question: string; answer: string; timezone: string }

/** Every answer given on bookings that were not cancelled, newest first. */
export async function listAnswers(ctx: Ctx, f: { types?: string[]; questions?: string[]; limit?: number } = {}): Promise<AnswerRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOOKING, "read");
    const params: unknown[] = [];
    const w = ["b.status <> 'cancelled'"];
    if (f.types?.length) w.push(`t.name ILIKE ANY ($${params.push(f.types.map((x) => `%${x}%`))}::text[])`);
    if (f.questions?.length) w.push(`x->>'question' ILIKE ANY ($${params.push(f.questions.map((x) => `%${x}%`))}::text[])`);
    return (await tx.query(
      `SELECT b.id AS booking_id, b.name, b.starts_at::text, t.name AS type_name, x->>'question' AS question, x->>'answer' AS answer, t.timezone
         FROM appt_booking b JOIN appt_type t ON t.id = b.type_id CROSS JOIN LATERAL jsonb_array_elements(b.answers) AS x
        WHERE ${w.join(" AND ")} ORDER BY b.starts_at DESC, x->>'question' LIMIT ${Math.min(f.limit ?? 500, 1000)}`,
      params,
    )).rows as AnswerRow[];
  });
}

// ---------------------------------------------------------------- free slots

export interface Slot { starts_at: string; ends_at: string; staff_ids: string[] }

/**
 * The times still free for a kind of appointment on one day of its clock, with who is free at each: inside the weekly hours, far enough ahead and not
 * too far, not on a closing day, not overlapping a meeting the person has not declined, and not the same moment as another booking of theirs. Each
 * slot is the length of the appointment; the buffer is kept free after it. `busy` holds what each person's Google Calendar already has.
 */
async function freeSlotsTx(tx: Tx, typeId: string, day: string, busy: Map<string, [string, string][]> = new Map(), onlyStaff?: string): Promise<Slot[]> {
  const t = (await tx.query("SELECT duration_minutes, buffer_minutes, min_notice_hours, max_days_ahead, timezone FROM appt_type WHERE id = $1 AND is_active", [typeId])).rows[0];
  if (!t) return [];
  if ((await tx.query("SELECT 1 FROM appt_closing WHERE $1::date BETWEEN date_from AND date_to LIMIT 1", [day])).rowCount) return [];
  const staff = (await tx.query(
    "SELECT ts.user_id FROM appt_type_staff ts JOIN app_user u ON u.id = ts.user_id WHERE ts.type_id = $1 AND u.is_active AND ($2::uuid IS NULL OR ts.user_id = $2) ORDER BY u.name",
    [typeId, onlyStaff ?? null],
  )).rows.map((r) => r.user_id as string);
  if (!staff.length) return [];
  const { rows } = await tx.query(
    `WITH win AS (
       SELECT h.start_time, h.end_time FROM appt_hours h WHERE h.type_id = $1 AND h.weekday = extract(dow FROM $2::date)::int
     ), cand AS (
       SELECT (($2::date + w.start_time + (n.n * ($3::int + $4::int)) * interval '1 minute') AT TIME ZONE $5) AS starts,
              (($2::date + w.start_time + (n.n * ($3::int + $4::int) + $3::int) * interval '1 minute') AT TIME ZONE $5) AS ends,
              (($2::date + w.start_time + (n.n * ($3::int + $4::int) + $3::int) * interval '1 minute')) AS local_end, w.end_time
         FROM win w CROSS JOIN generate_series(0, 300) AS n(n)
     )
     SELECT c.starts::text AS starts_at, c.ends::text AS ends_at, st.id AS staff_id FROM cand c CROSS JOIN unnest($8::uuid[]) WITH ORDINALITY AS st(id, ord)
      WHERE c.local_end <= $2::date + c.end_time
        AND c.starts >= now() + make_interval(hours => $6::int)
        AND c.starts < now() + make_interval(days => $7::int + 1)
        AND $2::date <= ((now() AT TIME ZONE $5)::date + $7::int)
        AND NOT EXISTS (SELECT 1 FROM cal_attendee a JOIN cal_event e ON e.id = a.event_id
                         WHERE a.user_id = st.id AND a.status <> 'declined' AND NOT e.all_day AND tstzrange(e.starts_at, e.ends_at) && tstzrange(c.starts, c.ends + make_interval(mins => $4::int)))
        AND NOT EXISTS (SELECT 1 FROM appt_booking b WHERE b.staff_id = st.id AND b.status <> 'cancelled' AND b.starts_at = c.starts)
      ORDER BY c.starts, st.ord`,
    [typeId, day, t.duration_minutes, t.buffer_minutes, t.timezone, t.min_notice_hours, t.max_days_ahead, staff],
  );
  const gap = t.buffer_minutes * 60_000;
  const spans = new Map([...busy].map(([k, v]) => [k, v.map(([a, b]) => [Date.parse(a), Date.parse(b)] as const)]));
  const out = new Map<string, Slot>();
  for (const r of rows as { starts_at: string; ends_at: string; staff_id: string }[]) {
    const mine = spans.get(r.staff_id);
    if (mine?.some(([a, b]) => Date.parse(r.starts_at) < b && Date.parse(r.ends_at) + gap > a)) continue;
    const s = out.get(r.starts_at) ?? { starts_at: r.starts_at, ends_at: r.ends_at, staff_ids: [] };
    s.staff_ids.push(r.staff_id);
    out.set(r.starts_at, s);
  }
  return [...out.values()];
}

/** What each person's Google Calendar already holds on one day of the kind's clock (nobody when not connected or unreachable). */
async function busyOn(tenantId: string, typeId: string, day: string, fetcher?: Fetcher, onlyStaff?: string): Promise<Map<string, [string, string][]>> {
  const rows = await withTenant(tenantId, async (tx) => (await tx.query(
    `SELECT ts.user_id, ($2::date::timestamp AT TIME ZONE t.timezone)::text AS from_at, (($2::date + 1)::timestamp AT TIME ZONE t.timezone)::text AS to_at
       FROM appt_type t JOIN appt_type_staff ts ON ts.type_id = t.id
      WHERE t.id = $1 AND t.is_active AND ($3::uuid IS NULL OR ts.user_id = $3) AND EXISTS (SELECT 1 FROM appt_google g WHERE g.user_id = ts.user_id)`,
    [typeId, day, onlyStaff ?? null],
  )).rows as { user_id: string; from_at: string; to_at: string }[]);
  const busy = await Promise.all(rows.map((r) => googleBusy(tenantId, r.user_id, new Date(r.from_at).toISOString(), new Date(r.to_at).toISOString(), fetcher)));
  return new Map(rows.map((r, i) => [r.user_id, busy[i]!]));
}

// ---------------------------------------------------------------- public: look up, book, cancel (no sign-in)

function parts(token: string): [string, string] | null {
  const [t, s] = token.split(".");
  return t && s && UUID.test(t) ? [t, s] : null;
}

export interface PublicType {
  id: string; company: string; name: string; description: string | null; location: string | null; duration_minutes: number; timezone: string; max_days_ahead: number; staff_name: string;
  intro: string | null; assign: "auto" | "visitor"; staff: Person[]; questions: Question[];
}

/** The kind of appointment behind a public address, or nothing for a wrong or switched-off one. */
export async function publicType(tenantId: string | null, slug: string): Promise<PublicType | null> {
  if (!tenantId) return null;
  return withTenant(tenantId, async (tx) => {
    const r = (await tx.query(
      `SELECT t.id, (SELECT name FROM tenant) AS company, t.name, t.description, t.location, t.duration_minutes, t.timezone, t.max_days_ahead, t.intro, t.assign,
              (SELECT string_agg(su.name, ', ' ORDER BY su.name) FROM appt_type_staff ts JOIN app_user su ON su.id = ts.user_id AND su.is_active WHERE ts.type_id = t.id) AS staff_name,
              ${STAFF_SQL}, ${QUESTIONS_SQL}
         FROM appt_type t WHERE t.slug = $1 AND t.is_active`,
      [slug],
    )).rows[0];
    return (r as PublicType | undefined) ?? null;
  });
}

/** Free slots on one day, as the visitor would be offered them; with staffId, only that person's. */
export async function publicSlots(tenantId: string, typeId: string, day: string, fetcher?: Fetcher, staffId?: string): Promise<Slot[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) return [];
  if (staffId && !UUID.test(staffId)) return [];
  const busy = await busyOn(tenantId, typeId, day, fetcher, staffId);
  return withTenant(tenantId, (tx) => freeSlotsTx(tx, typeId, day, busy, staffId));
}

const bookInput = z.object({
  startsAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Choose a time."),
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email: z.string().trim().max(200).refine((v) => EMAIL.test(v), "Enter a valid email address."),
  phone: z.string().trim().max(40).optional().transform((v) => v || null),
  note: z.string().trim().max(1000).optional().transform((v) => v || null),
  // The person the visitor picked, when the kind lets them pick.
  staffId: z.string().regex(UUID).optional().or(blankToUndef),
  answers: z.record(z.string(), z.union([z.string(), z.array(z.string()).max(30)])).default({}),
});

/**
 * A visitor takes a slot. The slot is checked again inside the booking (someone may have taken it a moment ago), a person is chosen (the visitor's
 * pick, or the free one with the fewest bookings that day), the meeting is put on their calendar, and both sides are emailed; the visitor's mail
 * carries a private link to cancel. A kind that doesn't confirm automatically leaves the booking waiting for staff to confirm it.
 */
export async function bookSlot(tenantId: string, typeId: string, raw: z.input<typeof bookInput>, baseUrl: string, fetcher?: Fetcher): Promise<{ token: string; starts_at: string; status: BookingStatus }> {
  const d = check(bookInput, raw, UserError);
  const secret = randomBytes(24).toString("base64url");
  const starts = new Date(d.startsAt).toISOString();
  const dayOf = await withTenant(tenantId, async (tx) => (await tx.query("SELECT ($1::timestamptz AT TIME ZONE t.timezone)::date::text AS d FROM appt_type t WHERE t.id = $2 AND t.is_active", [starts, typeId])).rows[0]?.d as string | undefined);
  const busy = dayOf ? await busyOn(tenantId, typeId, dayOf, fetcher) : new Map<string, [string, string][]>();
  const made = await withTenant(tenantId, async (tx) => {
    // One booking at a time per company: people can take several kinds, so a lock per kind would not stop a double booking.
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`appt:${tenantId}`]);
    const t = (await tx.query(
      `SELECT t.name, t.duration_minutes, t.location, t.timezone, t.slug, t.assign, t.auto_confirm, t.confirmation, (SELECT name FROM tenant) AS company, t.add_meet, ${QUESTIONS_SQL}
         FROM appt_type t WHERE t.id = $1 AND t.is_active`,
      [typeId],
    )).rows[0];
    if (!t) throw new UserError("This kind of appointment isn't available.");
    const answers = answersFor(t.questions as Question[], d.answers);
    const day = (await tx.query("SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d", [starts, t.timezone])).rows[0].d as string;
    const pick = t.assign === "visitor" ? d.staffId : undefined;
    const slot = (await freeSlotsTx(tx, typeId, day, busy, pick)).find((s) => new Date(s.starts_at).toISOString() === starts);
    if (!slot) throw new UserError("Sorry, that time was just taken or is no longer open. Please choose another.");
    // The free person with the fewest bookings that day, then by name.
    const staffId = (await tx.query(
      `SELECT s.id FROM unnest($1::uuid[]) AS s(id) JOIN app_user u ON u.id = s.id
        ORDER BY (SELECT count(*) FROM appt_booking b WHERE b.staff_id = s.id AND b.status <> 'cancelled' AND (b.starts_at AT TIME ZONE $2)::date = $3::date), u.name LIMIT 1`,
      [slot.staff_ids, t.timezone, day],
    )).rows[0].id as string;
    const staff = (await tx.query("SELECT name, email FROM app_user WHERE id = $1", [staffId])).rows[0] as { name: string; email: string | null };
    const ends = new Date(slot.ends_at).toISOString();
    const status: BookingStatus = t.auto_confirm ? "confirmed" : "pending";
    const about = [`Booked online by ${d.name} <${d.email}>`, d.phone ? `Phone: ${d.phone}` : null, d.note, ...answers.map((a) => `${a.question}: ${a.answer}`)].filter(Boolean).join("\n");
    const ev = (await tx.query(
      "INSERT INTO cal_event (tenant_id, title, starts_at, ends_at, location, description, organizer_id, visibility) VALUES ($1,$2,$3,$4,$5,$6,$7,'private') RETURNING id",
      [tenantId, `${t.name}: ${d.name}`, starts, ends, t.location, about, staffId],
    )).rows[0];
    await tx.query("INSERT INTO cal_attendee (tenant_id, event_id, user_id, status) VALUES ($1,$2,$3,'accepted')", [tenantId, ev.id, staffId]);
    const bookingId = (await tx.query(
      "INSERT INTO appt_booking (tenant_id, type_id, event_id, staff_id, name, email, phone, note, starts_at, ends_at, token_hash, status, answers, confirmed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb, CASE WHEN $12 = 'confirmed' THEN now() END) RETURNING id",
      [tenantId, typeId, ev.id, staffId, d.name, d.email, d.phone, d.note, starts, ends, sha256(secret), status, JSON.stringify(answers)],
    )).rows[0].id as string;
    const local = (await tx.query("SELECT to_char($1::timestamptz AT TIME ZONE $2, 'Dy DD Mon YYYY HH24:MI') AS w", [starts, t.timezone])).rows[0].w as string;
    const link = `${baseUrl}/book/cancel/${tenantId}.${secret}`;
    const where = t.location ? ` at ${t.location}` : "";
    await queueMail(tx, tenantId, status === "confirmed"
      ? { to: d.email, subject: `Booked: ${t.name} on ${local}`, text: `Hello ${d.name},\n\nYour ${t.name} with ${t.company} is booked for ${local} (${t.timezone}) with ${staff.name}${where}.${t.confirmation ? `\n\n${t.confirmation}` : ""}\n\nNeed to cancel? Use this link:\n${link}\n` }
      : { to: d.email, subject: `Requested: ${t.name} on ${local}`, text: `Hello ${d.name},\n\nWe have your request for ${t.name} with ${t.company} on ${local} (${t.timezone}). We will email you when it is confirmed.\n\nChanged your mind? Use this link:\n${link}\n` });
    if (staff.email) {
      await queueMail(tx, tenantId, {
        to: staff.email, subject: `${status === "confirmed" ? "New booking" : "To confirm"}: ${t.name} with ${d.name}`,
        text: `${d.name} <${d.email}>${d.phone ? `, ${d.phone}` : ""} booked ${t.name} for ${local} (${t.timezone}).${status === "pending" ? " Please confirm it in Appointments." : ""}${d.note ? `\n\n${d.note}` : ""}${answers.length ? `\n\n${answers.map((a) => `${a.question}: ${a.answer}`).join("\n")}` : ""}`,
      });
    }
    return { bookingId, staffId, title: `${t.name}: ${d.name}`, location: t.location as string | null, meet: t.add_meet as boolean, ends, status, about };
  }).catch((e) => {
    // Two people taking one person's slot in the same instant: the database refuses the second.
    if (uniqueViolation(e) !== null) throw new UserError("Sorry, that time was just taken. Please choose another.");
    throw e;
  });
  // The booking stands whatever Google says: the event (with its invitation and Meet link) is added afterwards. A booking waiting for
  // confirmation gets none yet, so the visitor is not invited to something nobody has agreed to; confirmBooking adds it.
  if (made.status === "confirmed") {
    const g = await googleCreateEvent(tenantId, made.staffId, {
      title: made.title, description: made.about, location: made.location,
      startsAt: starts, endsAt: made.ends, guestEmail: d.email, guestName: d.name, meet: made.meet, requestId: made.bookingId,
    }, fetcher);
    if (g) await withTenant(tenantId, (tx) => tx.query("UPDATE appt_booking SET google_event_id = $2, meet_url = $3 WHERE id = $1", [made.bookingId, g.id, g.meetUrl]));
  }
  return { token: `${tenantId}.${secret}`, starts_at: starts, status: made.status };
}

export interface CancelView {
  company: string; type_name: string; name: string; starts_at: string; timezone: string; status: BookingStatus; past: boolean;
  staff_name: string; location: string | null; confirmation: string | null; meet_url: string | null; can_cancel: boolean; min_cancel_hours: number;
}

export async function viewBooking(token: string): Promise<CancelView | null> {
  const p = parts(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const r = (await tx.query(
      `SELECT (SELECT name FROM tenant) AS company, t.name AS type_name, b.name, b.starts_at::text, t.timezone, b.status, (b.starts_at < now()) AS past,
              u.name AS staff_name, t.location, t.confirmation, b.meet_url, t.min_cancel_hours,
              (b.status <> 'cancelled' AND b.starts_at >= now() + make_interval(hours => t.min_cancel_hours)) AS can_cancel
         FROM appt_booking b JOIN appt_type t ON t.id = b.type_id JOIN app_user u ON u.id = b.staff_id WHERE b.token_hash = $1`,
      [sha256(p[1])],
    )).rows[0];
    return (r as CancelView | undefined) ?? null;
  });
}

/** The visitor cancels with their private link, up to the kind's cancellation window. Frees the slot and the person's calendar, and tells them. */
export async function cancelWithToken(token: string, fetcher?: Fetcher): Promise<void> {
  const p = parts(token);
  if (!p) throw new UserError("This link isn't valid.");
  const gone = await withTenant(p[0], async (tx) => {
    const b = (await tx.query(
      `SELECT b.id, b.status, b.event_id, b.google_event_id, b.staff_id, b.name, b.starts_at < now() AS past, t.name AS type_name, u.email AS staff_email,
              b.starts_at < now() + make_interval(hours => t.min_cancel_hours) AS too_late
         FROM appt_booking b JOIN appt_type t ON t.id = b.type_id JOIN app_user u ON u.id = b.staff_id WHERE b.token_hash = $1 FOR UPDATE OF b`,
      [sha256(p[1])],
    )).rows[0];
    if (!b) throw new UserError("This link isn't valid.");
    if (b.status === "cancelled") throw new UserError("This booking was already cancelled.");
    if (b.past) throw new UserError("That appointment is in the past.");
    if (b.too_late) throw new UserError("It is too late to cancel online. Please contact us instead.");
    await tx.query("UPDATE appt_booking SET status = 'cancelled', cancelled_at = now(), event_id = NULL WHERE id = $1", [b.id]);
    if (b.event_id) await tx.query("DELETE FROM cal_event WHERE id = $1", [b.event_id]);
    if (b.staff_email) await queueMail(tx, p[0], { to: b.staff_email as string, subject: `Cancelled: ${b.type_name} with ${b.name}`, text: `${b.name} cancelled their ${b.type_name}.` });
    return { eventId: b.google_event_id as string | null, staffId: b.staff_id as string };
  });
  if (gone.eventId) await googleDeleteEvent(p[0], gone.staffId, gone.eventId, fetcher);
}

/** Managers may confirm or cancel any booking; the person a booking is with may confirm or cancel their own. */
async function assertCanHandle(tx: Tx, ctx: Ctx, staffId: string): Promise<void> {
  if (await can(tx, ctx, catalogue, BOOKING, "write")) return;
  if (staffId === ctx.userId && (await can(tx, ctx, catalogue, BOOKING, "read"))) return;
  throw new ForbiddenError(BOOKING, "write");
}

/** Staff confirm a booking that was waiting for them; the visitor is told, and the person's Google Calendar gets the event and invitation. */
export async function confirmBooking(ctx: Ctx, id: string, fetcher?: Fetcher): Promise<void> {
  const b = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOOKING, "read");
    const b = (await tx.query(
      `SELECT b.status, b.name, b.email, b.phone, b.note, b.answers, b.staff_id, b.starts_at::text, b.ends_at::text, b.starts_at < now() AS past, t.add_meet,
              t.name AS type_name, t.timezone, t.location, t.confirmation, u.name AS staff_name, (SELECT name FROM tenant) AS company,
              to_char(b.starts_at AT TIME ZONE t.timezone, 'Dy DD Mon YYYY HH24:MI') AS local
         FROM appt_booking b JOIN appt_type t ON t.id = b.type_id JOIN app_user u ON u.id = b.staff_id WHERE b.id = $1 FOR UPDATE OF b`,
      [id],
    )).rows[0];
    if (!b) throw new UserError("That booking isn't available.");
    await assertCanHandle(tx, ctx, b.staff_id as string);
    if (b.status !== "pending") throw new UserError(b.status === "cancelled" ? "This booking was cancelled." : "This booking is already confirmed.");
    if (b.past) throw new UserError("That appointment is in the past.");
    await tx.query("UPDATE appt_booking SET status = 'confirmed', confirmed_at = now() WHERE id = $1", [id]);
    await queueMail(tx, ctx.tenantId, {
      to: b.email as string, subject: `Confirmed: ${b.type_name} on ${b.local}`,
      text: `Hello ${b.name},\n\nYour ${b.type_name} with ${b.company} on ${b.local} (${b.timezone}) with ${b.staff_name}${b.location ? ` at ${b.location}` : ""} is confirmed.${b.confirmation ? `\n\n${b.confirmation}` : ""}\n`,
    });
    return b as { name: string; email: string; phone: string | null; note: string | null; answers: Answer[]; staff_id: string; starts_at: string; ends_at: string; add_meet: boolean; type_name: string; location: string | null };
  });
  const about = [`Booked online by ${b.name} <${b.email}>`, b.phone ? `Phone: ${b.phone}` : null, b.note, ...b.answers.map((a) => `${a.question}: ${a.answer}`)].filter(Boolean).join("\n");
  const g = await googleCreateEvent(ctx.tenantId, b.staff_id, {
    title: `${b.type_name}: ${b.name}`, description: about, location: b.location, startsAt: new Date(b.starts_at).toISOString(), endsAt: new Date(b.ends_at).toISOString(),
    guestEmail: b.email, guestName: b.name, meet: b.add_meet, requestId: id,
  }, fetcher);
  if (g) await withTenant(ctx.tenantId, (tx) => tx.query("UPDATE appt_booking SET google_event_id = $2, meet_url = $3 WHERE id = $1", [id, g.id, g.meetUrl]));
}

/** Staff cancel (or turn down) a booking from the app. */
export async function cancelBooking(ctx: Ctx, id: string, fetcher?: Fetcher): Promise<void> {
  const gone = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOOKING, "read");
    const b = (await tx.query("SELECT b.status, b.event_id, b.google_event_id, b.staff_id, b.name, b.email, t.name AS type_name FROM appt_booking b JOIN appt_type t ON t.id = b.type_id WHERE b.id = $1 FOR UPDATE OF b", [id])).rows[0];
    if (!b) throw new UserError("That booking isn't available.");
    await assertCanHandle(tx, ctx, b.staff_id as string);
    if (b.status === "cancelled") throw new UserError("This booking was already cancelled.");
    await tx.query("UPDATE appt_booking SET status = 'cancelled', cancelled_at = now(), event_id = NULL WHERE id = $1", [id]);
    if (b.event_id) await tx.query("DELETE FROM cal_event WHERE id = $1", [b.event_id]);
    await queueMail(tx, ctx.tenantId, { to: b.email as string, subject: `Cancelled: ${b.type_name}`, text: `Hello ${b.name},\n\nWe are sorry: your ${b.type_name} has been cancelled. Please book another time if you still need it.\n` });
    return { eventId: b.google_event_id as string | null, staffId: b.staff_id as string };
  });
  if (gone.eventId) await googleDeleteEvent(ctx.tenantId, gone.staffId, gone.eventId, fetcher);
}
