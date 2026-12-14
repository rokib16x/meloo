import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type { Tx } from "@/platform/db/pool";
import { withTenant } from "@/platform/db/tx";
import { check } from "@/platform/data/validate";
import { UserError, uniqueViolation } from "@/platform/errors";
import { queueMail } from "@/platform/mail/outbox";
import { emit } from "@/platform/events";
import { assertCan, can, ForbiddenError, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";
import { googleBusy, googleCreateEvent, googleDeleteEvent, type Fetcher } from "./google";

const TYPE = "appointments.type";
const BOOKING = "appointments.booking";
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const PHONE = /^[+\d(][\d\s()+-]{4,30}$/;

export type QuestionKind = "char" | "text" | "phone" | "select" | "radio" | "checkbox";
export const QUESTION_KINDS: QuestionKind[] = ["char", "text", "phone", "select", "radio", "checkbox"];
export type BookingStatus = "pending" | "confirmed" | "cancelled";

export interface Hours { weekday: number; start: string; end: string }
export interface Person { id: string; name: string }
export interface Resource { id: string; name: string; capacity: number; is_active: boolean }
export interface CustomSlot { starts_at: string; ends_at: string }
export interface Question { id: string; type_id: string; seq: number; label: string; kind: QuestionKind; options: string[]; required: boolean }
export interface ApptType {
  id: string; name: string; slug: string; description: string | null; location: string | null; staff_id: string; staff_name: string; duration_minutes: number; buffer_minutes: number;
  min_notice_hours: number; max_days_ahead: number; timezone: string; is_active: boolean; add_meet: boolean; hours: Hours[];
  staff: Person[]; intro: string | null; confirmation: string | null; min_cancel_hours: number; assign: "auto" | "visitor"; auto_confirm: boolean; questions: Question[];
  upcoming: number; to_confirm: number;
  schedule: "weekly" | "custom"; date_from: string | null; date_to: string | null; book_on: "staff" | "resources"; manage_capacity: boolean; confirm_over_pct: number | null;
  max_guests: number; reminder_hours: number | null; ask_rating: boolean; create_lead: boolean; one_off: boolean; created_by: string | null;
  resources: Resource[]; slots: CustomSlot[]; avg_rating: string | null; ratings: number;
}
export interface Answer { question: string; answer: string }
export interface Booking {
  id: string; type_id: string; type_name: string; name: string; email: string; phone: string | null; note: string | null; starts_at: string; ends_at: string; status: BookingStatus;
  staff_id: string; staff_name: string; meet_url: string | null; google_event_id: string | null; answers: Answer[]; created_at: string; timezone: string;
  resource_id: string | null; resource_name: string | null; seats: number; guests: string[]; booked_by_name: string | null; rating: number | null; rating_note: string | null;
  /** The day and time on the kind's own clock. */
  local_day: string; local_time: string; local_end: string;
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
  schedule: z.enum(["weekly", "custom"]).default("weekly"),
  dateFrom: z.string().regex(DAY, "Enter a date.").optional().or(blankToUndef),
  dateTo: z.string().regex(DAY, "Enter a date.").optional().or(blankToUndef),
  // Custom schedule: the times offered, as local date-times on the kind's clock ("2026-12-20T10:00").
  slots: z.array(z.object({ start: z.string().regex(LOCAL, "Enter a date and time."), end: z.string().regex(LOCAL, "Enter a date and time.") })).max(200, "At most 200 times.").default([]),
  bookOn: z.enum(["staff", "resources"]).default("staff"),
  resourceIds: z.array(z.string().uuid()).max(100).default([]),
  manageCapacity: z.boolean().default(false),
  confirmOverPct: z.coerce.number().int().min(1, "Between 1 and 100%.").max(100, "Between 1 and 100%.").optional().or(blankToUndef),
  maxGuests: z.coerce.number().int().min(0).max(10, "At most 10 guests.").default(0),
  reminderHours: z.coerce.number().int().min(1, "Between 1 and 168 hours.").max(168, "Between 1 and 168 hours.").optional().or(blankToUndef),
  askRating: z.boolean().default(false),
  createLead: z.boolean().default(false),
});
export type TypeInput = z.input<typeof typeInput>;

const HOURS_SQL = "COALESCE((SELECT json_agg(json_build_object('weekday', h.weekday, 'start', to_char(h.start_time, 'HH24:MI'), 'end', to_char(h.end_time, 'HH24:MI')) ORDER BY h.weekday, h.start_time) FROM appt_hours h WHERE h.type_id = t.id), '[]'::json) AS hours";
const STAFF_SQL = "COALESCE((SELECT json_agg(json_build_object('id', su.id, 'name', su.name) ORDER BY su.id = t.staff_id DESC, su.name) FROM appt_type_staff ts JOIN app_user su ON su.id = ts.user_id WHERE ts.type_id = t.id), '[]'::json) AS staff";
const QUESTIONS_SQL = "COALESCE((SELECT json_agg(json_build_object('id', q.id, 'type_id', q.type_id, 'seq', q.seq, 'label', q.label, 'kind', q.kind, 'options', q.options, 'required', q.required) ORDER BY q.seq, q.label) FROM appt_question q WHERE q.type_id = t.id), '[]'::json) AS questions";
const RESOURCES_SQL = "COALESCE((SELECT json_agg(json_build_object('id', r.id, 'name', r.name, 'capacity', r.capacity, 'is_active', r.is_active) ORDER BY r.capacity, r.name) FROM appt_type_resource tr JOIN appt_resource r ON r.id = tr.resource_id WHERE tr.type_id = t.id), '[]'::json) AS resources";
// Custom times from today on, on the kind's clock as local date-times.
const SLOTS_SQL = "COALESCE((SELECT json_agg(json_build_object('starts_at', to_char(s.starts_at AT TIME ZONE t.timezone, 'YYYY-MM-DD\"T\"HH24:MI'), 'ends_at', to_char(s.ends_at AT TIME ZONE t.timezone, 'YYYY-MM-DD\"T\"HH24:MI')) ORDER BY s.starts_at) FROM appt_slot s WHERE s.type_id = t.id AND s.ends_at >= date_trunc('day', now())), '[]'::json) AS slots";
const TYPE_SELECT = `SELECT t.id, t.name, t.slug, t.description, t.location, t.staff_id, u.name AS staff_name, t.duration_minutes, t.buffer_minutes, t.min_notice_hours, t.max_days_ahead, t.timezone, t.is_active, t.add_meet,
                            t.intro, t.confirmation, t.min_cancel_hours, t.assign, t.auto_confirm, ${HOURS_SQL}, ${STAFF_SQL}, ${QUESTIONS_SQL},
                            t.schedule, t.date_from::text, t.date_to::text, t.book_on, t.manage_capacity, t.confirm_over_pct, t.max_guests, t.reminder_hours, t.ask_rating, t.create_lead, t.one_off, t.created_by,
                            ${RESOURCES_SQL}, ${SLOTS_SQL},
                            (SELECT round(avg(b.rating), 1)::text FROM appt_booking b WHERE b.type_id = t.id AND b.rating IS NOT NULL) AS avg_rating,
                            (SELECT count(*)::int FROM appt_booking b WHERE b.type_id = t.id AND b.rating IS NOT NULL) AS ratings,
                            (SELECT count(*)::int FROM appt_booking b WHERE b.type_id = t.id AND b.status <> 'cancelled' AND b.ends_at >= now()) AS upcoming,
                            (SELECT count(*)::int FROM appt_booking b WHERE b.type_id = t.id AND b.status = 'pending' AND b.ends_at >= now()) AS to_confirm
                       FROM appt_type t JOIN app_user u ON u.id = t.staff_id`;

export interface TypeFilter { includeInactive?: boolean; published?: boolean; mine?: boolean; names?: string[]; staff?: string[]; oneOff?: boolean }

export async function listTypes(ctx: Ctx, includeInactive: boolean | TypeFilter = false): Promise<ApptType[]> {
  const f: TypeFilter = typeof includeInactive === "boolean" ? { includeInactive } : includeInactive;
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "read");
    const params: unknown[] = [];
    const w = [f.includeInactive || f.published === false ? "TRUE" : "t.is_active", f.oneOff ? "t.one_off" : "NOT t.one_off"];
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
  if (d.dateFrom && d.dateTo && d.dateTo < d.dateFrom) throw new UserError("The last day can't be before the first.");
  const slots = [...d.slots].sort((a, b) => a.start.localeCompare(b.start));
  for (const [i, x] of slots.entries()) {
    if (x.end <= x.start) throw new UserError("Each time must end after it starts.");
    if (slots[i + 1] && slots[i + 1]!.start < x.end) throw new UserError("Two of the times overlap.");
  }
  if (d.schedule === "custom" && !slots.length) throw new UserError("Add at least one time to offer.");
  const resourceIds = [...new Set(d.resourceIds)];
  if (d.bookOn === "resources" && !resourceIds.length) throw new UserError("Choose the resources that are booked.");
  const id = await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, d.id ? "write" : "create");
    if (!(await tx.query("SELECT 1 FROM pg_timezone_names WHERE name = $1", [d.timezone])).rowCount) throw new UserError("That time zone isn't known. Use a name like Asia/Dhaka.");
    const ok = (await tx.query("SELECT count(*)::int AS n FROM app_user WHERE id = ANY($1::uuid[]) AND is_active", [staff])).rows[0].n as number;
    if (ok !== staff.length) throw new UserError("That person isn't available.");
    if (resourceIds.length && (await tx.query("SELECT count(*)::int AS n FROM appt_resource WHERE id = ANY($1::uuid[]) AND is_active", [resourceIds])).rows[0].n !== resourceIds.length) throw new UserError("That resource isn't available.");
    const capacity = d.bookOn === "resources" && d.manageCapacity;
    const vals = [d.name, d.slug, d.description, d.location, staff[0], d.durationMinutes, d.bufferMinutes, d.minNoticeHours, d.maxDaysAhead, d.timezone, d.isActive, d.addMeet, d.intro, d.confirmation, d.minCancelHours, d.assign, d.autoConfirm,
      d.schedule, d.schedule === "weekly" ? d.dateFrom ?? null : null, d.schedule === "weekly" ? d.dateTo ?? null : null, d.bookOn, capacity, capacity ? d.confirmOverPct ?? null : null, d.maxGuests, d.reminderHours ?? null, d.askRating, d.createLead];
    let typeId = d.id;
    if (typeId) {
      const n = (await tx.query(
        `UPDATE appt_type SET name=$2, slug=$3, description=$4, location=$5, staff_id=$6, duration_minutes=$7, buffer_minutes=$8, min_notice_hours=$9, max_days_ahead=$10, timezone=$11, is_active=$12, add_meet=$13,
                intro=$14, confirmation=$15, min_cancel_hours=$16, assign=$17, auto_confirm=$18, schedule=$19, date_from=$20, date_to=$21, book_on=$22, manage_capacity=$23,
                confirm_over_pct=$24, max_guests=$25, reminder_hours=$26, ask_rating=$27, create_lead=$28 WHERE id = $1`,
        [typeId, ...vals],
      )).rowCount;
      if (!n) throw new UserError("That kind of appointment isn't available.");
    } else {
      typeId = (await tx.query(
        `INSERT INTO appt_type (tenant_id, name, slug, description, location, staff_id, duration_minutes, buffer_minutes, min_notice_hours, max_days_ahead, timezone, is_active, add_meet, intro, confirmation, min_cancel_hours, assign, auto_confirm,
                                schedule, date_from, date_to, book_on, manage_capacity, confirm_over_pct, max_guests, reminder_hours, ask_rating, create_lead, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29) RETURNING id`,
        [ctx.tenantId, ...vals, ctx.userId],
      )).rows[0].id as string;
    }
    await tx.query("DELETE FROM appt_hours WHERE type_id = $1", [typeId]);
    for (const h of sorted) await tx.query("INSERT INTO appt_hours (tenant_id, type_id, weekday, start_time, end_time) VALUES ($1,$2,$3,$4,$5)", [ctx.tenantId, typeId, h.weekday, h.start, h.end]);
    await tx.query("DELETE FROM appt_type_staff WHERE type_id = $1 AND user_id <> ALL($2::uuid[])", [typeId, staff]);
    await tx.query("INSERT INTO appt_type_staff (tenant_id, type_id, user_id) SELECT $1, $2, x FROM unnest($3::uuid[]) AS x ON CONFLICT DO NOTHING", [ctx.tenantId, typeId, staff]);
    await tx.query("DELETE FROM appt_type_resource WHERE type_id = $1 AND resource_id <> ALL($2::uuid[])", [typeId, resourceIds]);
    await tx.query("INSERT INTO appt_type_resource (tenant_id, type_id, resource_id) SELECT $1, $2, x FROM unnest($3::uuid[]) AS x ON CONFLICT DO NOTHING", [ctx.tenantId, typeId, resourceIds]);
    await replaceSlotsTx(tx, ctx.tenantId, typeId!, d.schedule === "custom" ? slots : [], d.timezone);
    return typeId!;
  }).catch(friendly);
  return getType(ctx, id);
}

/** Replace a kind's custom times from today on (past ones stay as they were), reading them on the kind's clock. */
async function replaceSlotsTx(tx: Tx, tenantId: string, typeId: string, slots: { start: string; end: string }[], timezone: string): Promise<void> {
  await tx.query("DELETE FROM appt_slot WHERE type_id = $1 AND ends_at >= date_trunc('day', now())", [typeId]);
  if (!slots.length) return;
  await tx.query(
    `INSERT INTO appt_slot (tenant_id, type_id, starts_at, ends_at)
     SELECT $1, $2, a::timestamp AT TIME ZONE $5, b::timestamp AT TIME ZONE $5 FROM unnest($3::text[], $4::text[]) AS x(a, b) ON CONFLICT DO NOTHING`,
    [tenantId, typeId, slots.map((x) => x.start), slots.map((x) => x.end), timezone],
  );
}

// ---------------------------------------------------------------- resources

export async function listResources(ctx: Ctx, includeInactive = false): Promise<(Resource & { kinds: number; upcoming: number })[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "read");
    return (await tx.query(
      `SELECT r.id, r.name, r.capacity, r.is_active,
              (SELECT count(*)::int FROM appt_type_resource tr WHERE tr.resource_id = r.id) AS kinds,
              (SELECT count(*)::int FROM appt_booking b WHERE b.resource_id = r.id AND b.status <> 'cancelled' AND b.ends_at >= now()) AS upcoming
         FROM appt_resource r WHERE $1::boolean OR r.is_active ORDER BY r.is_active DESC, r.name`,
      [includeInactive],
    )).rows;
  });
}

const resourceInput = z.object({
  id: z.string().uuid().optional().or(blankToUndef),
  name: z.string().trim().min(1, "Give it a name, for example Table 4.").max(100),
  capacity: z.coerce.number().int().min(1, "At least 1 person.").max(1000, "At most 1000 people."),
});

export async function saveResource(ctx: Ctx, raw: z.input<typeof resourceInput>): Promise<Resource> {
  const d = check(resourceInput, raw, UserError);
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "write");
    const r = d.id
      ? (await tx.query("UPDATE appt_resource SET name = $2, capacity = $3 WHERE id = $1 RETURNING id, name, capacity, is_active", [d.id, d.name, d.capacity])).rows[0]
      : (await tx.query("INSERT INTO appt_resource (tenant_id, name, capacity) VALUES ($1,$2,$3) RETURNING id, name, capacity, is_active", [ctx.tenantId, d.name, d.capacity])).rows[0];
    if (!r) throw new UserError("That resource isn't available.");
    return r as Resource;
  }).catch((e) => {
    if (uniqueViolation(e) !== null) throw new UserError("There is already a resource with that name.");
    throw e;
  });
}

/** Archive or restore a resource; archived ones are no longer offered, bookings already on them stay. */
export async function setResourceActive(ctx: Ctx, id: string, active: boolean): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "write");
    await tx.query("UPDATE appt_resource SET is_active = $2 WHERE id = $1", [id, active]);
  });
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
function answersFor(questions: Question[], given: Record<string, string | string[] | undefined>, strict = true): Answer[] {
  const out: Answer[] = [];
  for (const q of questions) {
    const raw = given[q.id];
    const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map((x) => String(x).trim()).filter(Boolean);
    if (!list.length) {
      if (q.required && strict) throw new UserError(`Please answer: ${q.label}`);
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
  /** Local days on each kind's own clock, inclusive (for the schedule board). */
  dayFrom?: string; dayTo?: string; resources?: string[]; rated?: boolean;
}

const BOOKING_SELECT = `SELECT b.id, b.type_id, t.name AS type_name, b.name, b.email, b.phone, b.note, b.starts_at::text, b.ends_at::text, b.status, b.staff_id, u.name AS staff_name, b.meet_url, b.google_event_id, b.answers, b.created_at::text, t.timezone,
                                 b.resource_id, r.name AS resource_name, b.seats, b.guests, bb.name AS booked_by_name, b.rating, b.rating_note,
                                 to_char(b.starts_at AT TIME ZONE t.timezone, 'YYYY-MM-DD') AS local_day, to_char(b.starts_at AT TIME ZONE t.timezone, 'HH24:MI') AS local_time,
                                 to_char(b.ends_at AT TIME ZONE t.timezone, 'HH24:MI') AS local_end
                          FROM appt_booking b JOIN appt_type t ON t.id = b.type_id JOIN app_user u ON u.id = b.staff_id
                          LEFT JOIN appt_resource r ON r.id = b.resource_id LEFT JOIN app_user bb ON bb.id = b.booked_by`;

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
    if (f.dayFrom) w.push(`(b.starts_at AT TIME ZONE t.timezone)::date >= $${params.push(f.dayFrom)}::date`);
    if (f.dayTo) w.push(`(b.starts_at AT TIME ZONE t.timezone)::date <= $${params.push(f.dayTo)}::date`);
    if (f.resources?.length) w.push(`r.name ILIKE ANY (${like(f.resources)})`);
    if (f.rated) w.push("b.rating IS NOT NULL");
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

export interface Slot { starts_at: string; ends_at: string; staff_ids: string[]; resources: { id: string; free: number; capacity: number }[]; free_seats: number }

interface SlotOpts {
  /** What each person's Google Calendar already holds. */
  busy?: Map<string, [string, string][]>;
  onlyStaff?: string;
  /** Resources with capacity: how many people the booking is for. */
  seats?: number;
  /** Staff booking for a customer: the notice and how-far-ahead limits don't apply. */
  relax?: boolean;
}

/**
 * The times still free for a kind of appointment on one day of its clock. A weekly kind offers its weekly hours (inside its dates, when it has them),
 * cut into slots of the appointment's length with the buffer kept free after each; a custom kind offers the times listed for it. Never on a closing day,
 * never in the past, and (for visitors) far enough ahead and not too far.
 * Staff kinds: who is free at each time, meaning no meeting they haven't declined overlaps it and no booking of theirs starts then.
 * Resource kinds: the resources that can still take it, smallest first; with capacity managed, the seats left after overlapping bookings.
 */
async function freeSlotsTx(tx: Tx, typeId: string, day: string, o: SlotOpts = {}): Promise<Slot[]> {
  const t = (await tx.query(
    "SELECT duration_minutes, buffer_minutes, min_notice_hours, max_days_ahead, timezone, schedule, date_from::text, date_to::text, book_on, manage_capacity, staff_id FROM appt_type WHERE id = $1 AND is_active",
    [typeId],
  )).rows[0];
  if (!t) return [];
  if ((await tx.query("SELECT 1 FROM appt_closing WHERE $1::date BETWEEN date_from AND date_to LIMIT 1", [day])).rowCount) return [];
  if (t.schedule === "weekly" && ((t.date_from && day < t.date_from) || (t.date_to && day > t.date_to))) return [];
  const cands = (await tx.query(
    `WITH cand AS (
       SELECT (($2::date + w.start_time + (n.n * ($3::int + $4::int)) * interval '1 minute') AT TIME ZONE $5) AS starts,
              (($2::date + w.start_time + (n.n * ($3::int + $4::int) + $3::int) * interval '1 minute') AT TIME ZONE $5) AS ends
         FROM appt_hours w CROSS JOIN generate_series(0, 300) AS n(n)
        WHERE $6 = 'weekly' AND w.type_id = $1 AND w.weekday = extract(dow FROM $2::date)::int
          AND $2::date + w.start_time + (n.n * ($3::int + $4::int) + $3::int) * interval '1 minute' <= $2::date + w.end_time
       UNION ALL
       SELECT s.starts_at, s.ends_at FROM appt_slot s WHERE $6 = 'custom' AND s.type_id = $1 AND (s.starts_at AT TIME ZONE $5)::date = $2::date
     )
     SELECT starts::text AS starts_at, ends::text AS ends_at FROM cand
      WHERE starts > now()
        AND ($9::boolean OR (starts >= now() + make_interval(hours => $7::int) AND starts < now() + make_interval(days => $8::int + 1)
                             AND $2::date <= ((now() AT TIME ZONE $5)::date + $8::int)))
      ORDER BY starts`,
    [typeId, day, t.duration_minutes, t.buffer_minutes, t.timezone, t.schedule, t.min_notice_hours, t.max_days_ahead, !!o.relax],
  )).rows as { starts_at: string; ends_at: string }[];
  if (!cands.length) return [];
  const starts = cands.map((c) => c.starts_at);
  const ends = cands.map((c) => c.ends_at);

  if (t.book_on === "resources") {
    const seats = t.manage_capacity ? Math.max(1, o.seats ?? 1) : 1;
    // A booking without capacity management takes the whole resource; with it, only its seats.
    const { rows } = await tx.query(
      `SELECT c.i::int AS i, r.id, r.capacity,
              r.capacity - COALESCE((SELECT sum(CASE WHEN $5::boolean THEN b.seats ELSE r.capacity END) FROM appt_booking b
                                      WHERE b.resource_id = r.id AND b.status <> 'cancelled'
                                        AND tstzrange(b.starts_at, b.ends_at + make_interval(mins => $4::int)) && tstzrange(c.starts, c.ends + make_interval(mins => $4::int))), 0)::int AS free
         FROM unnest($1::timestamptz[], $2::timestamptz[]) WITH ORDINALITY AS c(starts, ends, i)
         CROSS JOIN (SELECT r.id, r.capacity, r.name FROM appt_type_resource tr JOIN appt_resource r ON r.id = tr.resource_id WHERE tr.type_id = $3 AND r.is_active) r
        ORDER BY c.i, r.capacity, r.name`,
      [starts, ends, typeId, t.buffer_minutes, !!t.manage_capacity],
    );
    const out = new Map<number, Slot>();
    for (const r of rows as { i: number; id: string; capacity: number; free: number }[]) {
      if (r.free < seats) continue;
      const c = cands[r.i - 1]!;
      const s = out.get(r.i) ?? { starts_at: c.starts_at, ends_at: c.ends_at, staff_ids: [t.staff_id as string], resources: [], free_seats: 0 };
      s.resources.push({ id: r.id, free: r.free, capacity: r.capacity });
      s.free_seats = Math.max(s.free_seats, r.free);
      out.set(r.i, s);
    }
    return [...out.values()];
  }

  const staff = (await tx.query(
    "SELECT ts.user_id FROM appt_type_staff ts JOIN app_user u ON u.id = ts.user_id WHERE ts.type_id = $1 AND u.is_active AND ($2::uuid IS NULL OR ts.user_id = $2) ORDER BY u.name",
    [typeId, o.onlyStaff ?? null],
  )).rows.map((r) => r.user_id as string);
  if (!staff.length) return [];
  const { rows } = await tx.query(
    `SELECT c.i::int AS i, st.id AS staff_id FROM unnest($1::timestamptz[], $2::timestamptz[]) WITH ORDINALITY AS c(starts, ends, i) CROSS JOIN unnest($3::uuid[]) WITH ORDINALITY AS st(id, ord)
      WHERE NOT EXISTS (SELECT 1 FROM cal_attendee a JOIN cal_event e ON e.id = a.event_id
                         WHERE a.user_id = st.id AND a.status <> 'declined' AND NOT e.all_day AND tstzrange(e.starts_at, e.ends_at) && tstzrange(c.starts, c.ends + make_interval(mins => $4::int)))
        AND NOT EXISTS (SELECT 1 FROM appt_booking b WHERE b.staff_id = st.id AND b.resource_id IS NULL AND b.status <> 'cancelled' AND b.starts_at = c.starts)
      ORDER BY c.i, st.ord`,
    [starts, ends, staff, t.buffer_minutes],
  );
  const gap = t.buffer_minutes * 60_000;
  const spans = new Map([...(o.busy ?? new Map<string, [string, string][]>())].map(([k, v]) => [k, v.map(([a, b]) => [Date.parse(a), Date.parse(b)] as const)]));
  const out = new Map<number, Slot>();
  for (const r of rows as { i: number; staff_id: string }[]) {
    const c = cands[r.i - 1]!;
    const mine = spans.get(r.staff_id);
    if (mine?.some(([a, b]) => Date.parse(c.starts_at) < b && Date.parse(c.ends_at) + gap > a)) continue;
    const s = out.get(r.i) ?? { starts_at: c.starts_at, ends_at: c.ends_at, staff_ids: [], resources: [], free_seats: 0 };
    s.staff_ids.push(r.staff_id);
    out.set(r.i, s);
  }
  return [...out.values()];
}

/** What each person's Google Calendar already holds on one day of the kind's clock (nobody when not connected or unreachable). */
async function busyOn(tenantId: string, typeId: string, day: string, fetcher?: Fetcher, onlyStaff?: string): Promise<Map<string, [string, string][]>> {
  const rows = await withTenant(tenantId, async (tx) => (await tx.query(
    `SELECT ts.user_id, ($2::date::timestamp AT TIME ZONE t.timezone)::text AS from_at, (($2::date + 1)::timestamp AT TIME ZONE t.timezone)::text AS to_at
       FROM appt_type t JOIN appt_type_staff ts ON ts.type_id = t.id
      WHERE t.id = $1 AND t.is_active AND t.book_on = 'staff' AND ($3::uuid IS NULL OR ts.user_id = $3) AND EXISTS (SELECT 1 FROM appt_google g WHERE g.user_id = ts.user_id)`,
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
  id: string; slug: string; company: string; name: string; description: string | null; location: string | null; duration_minutes: number; timezone: string; max_days_ahead: number; staff_name: string;
  intro: string | null; assign: "auto" | "visitor"; staff: Person[]; questions: Question[]; schedule: "weekly" | "custom"; book_on: "staff" | "resources"; manage_capacity: boolean;
  max_guests: number; max_seats: number; date_from: string | null; date_to: string | null;
  /** Custom kinds: the days that have a time, on the kind's clock. */
  slot_days: string[];
}

/** The kind of appointment behind a public address, or nothing for a wrong or switched-off one. */
export async function publicType(tenantId: string | null, slug: string): Promise<PublicType | null> {
  if (!tenantId) return null;
  return withTenant(tenantId, async (tx) => {
    const r = (await tx.query(
      `SELECT t.id, t.slug, (SELECT name FROM tenant) AS company, t.name, t.description, t.location, t.duration_minutes, t.timezone, t.max_days_ahead, t.intro, t.assign,
              t.schedule, t.book_on, t.manage_capacity, t.max_guests, t.date_from::text, t.date_to::text,
              (SELECT string_agg(su.name, ', ' ORDER BY su.name) FROM appt_type_staff ts JOIN app_user su ON su.id = ts.user_id AND su.is_active WHERE ts.type_id = t.id) AS staff_name,
              COALESCE((SELECT max(r.capacity) FROM appt_type_resource tr JOIN appt_resource r ON r.id = tr.resource_id AND r.is_active WHERE tr.type_id = t.id), 1) AS max_seats,
              COALESCE((SELECT array_agg(DISTINCT (s.starts_at AT TIME ZONE t.timezone)::date::text) FROM appt_slot s WHERE s.type_id = t.id AND s.starts_at > now()), '{}') AS slot_days,
              ${STAFF_SQL}, ${QUESTIONS_SQL}
         FROM appt_type t WHERE t.slug = $1 AND t.is_active`,
      [slug],
    )).rows[0];
    if (r) r.slot_days = [...(r.slot_days as string[])].sort();
    return (r as PublicType | undefined) ?? null;
  });
}

/** Free slots on one day, as the visitor would be offered them; with staffId, only that person's; with seats, only times with room for them. */
export async function publicSlots(tenantId: string, typeId: string, day: string, fetcher?: Fetcher, staffId?: string, seats?: number): Promise<Slot[]> {
  if (!DAY.test(day) || Number.isNaN(Date.parse(day))) return [];
  if (staffId && !UUID.test(staffId)) return [];
  const busy = await busyOn(tenantId, typeId, day, fetcher, staffId);
  return withTenant(tenantId, (tx) => freeSlotsTx(tx, typeId, day, { busy, onlyStaff: staffId, seats }));
}

const bookInput = z.object({
  startsAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Choose a time."),
  name: z.string().trim().min(1, "Enter the name.").max(120),
  email: z.string().trim().max(200).refine((v) => EMAIL.test(v), "Enter a valid email address."),
  phone: z.string().trim().max(40).optional().transform((v) => v || null),
  note: z.string().trim().max(1000).optional().transform((v) => v || null),
  // The person picked, when the kind lets the visitor pick (or staff book for a customer).
  staffId: z.string().regex(UUID).optional().or(blankToUndef),
  answers: z.record(z.string(), z.union([z.string(), z.array(z.string()).max(30)])).default({}),
  // Other people coming, by email: a list, or one per line or comma.
  guests: z.union([z.array(z.string()), z.string()]).default([]).transform((v) => (Array.isArray(v) ? v : v.split(/[\n,;]/)).map((x) => x.trim().toLowerCase()).filter(Boolean)),
  seats: z.coerce.number().int().min(1, "At least 1 person.").max(1000).default(1),
  // A shared link's code: its person is preselected.
  link: z.string().regex(/^[a-z0-9]{8,16}$/).optional().or(blankToUndef),
});
export type BookInput = z.input<typeof bookInput>;

interface Made { bookingId: string; staffId: string; title: string; location: string | null; meet: boolean; ends: string; status: BookingStatus; about: string; resource: boolean }

/**
 * Take a slot, for a visitor (by = null) or for a customer by a member of staff. The slot is checked again inside the booking under the company's booking
 * lock (someone may have taken it a moment ago). A staff kind goes to the picked person, or the free one with the fewest bookings that day, and becomes a
 * meeting on their calendar; a resource kind takes the smallest resource with room. The customer, their guests and the person are emailed; the customer's
 * mail carries a private link to cancel. A kind that doesn't confirm automatically, or a resource past its confirmation threshold, leaves it waiting.
 */
async function bookCore(tenantId: string, typeId: string, raw: BookInput, baseUrl: string, fetcher: Fetcher | undefined, by: Ctx | null): Promise<Made & { token: string; starts: string }> {
  const d = check(bookInput, raw, UserError);
  if (d.guests.length > 10 || d.guests.some((g) => g.length > 200 || !EMAIL.test(g))) throw new UserError("Enter each guest's email address, at most 10.");
  const guests = [...new Set(d.guests)].filter((g) => g !== d.email.toLowerCase());
  const secret = randomBytes(24).toString("base64url");
  const starts = new Date(d.startsAt).toISOString();
  const dayOf = await withTenant(tenantId, async (tx) => (await tx.query("SELECT ($1::timestamptz AT TIME ZONE t.timezone)::date::text AS d FROM appt_type t WHERE t.id = $2 AND t.is_active", [starts, typeId])).rows[0]?.d as string | undefined);
  const busy = dayOf ? await busyOn(tenantId, typeId, dayOf, fetcher) : new Map<string, [string, string][]>();
  const made = await withTenant(tenantId, async (tx) => {
    // One booking at a time per company: people can take several kinds and resources several bookings, so a lock per kind would not be enough.
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`appt:${tenantId}`]);
    const t = (await tx.query(
      `SELECT t.name, t.duration_minutes, t.location, t.timezone, t.slug, t.assign, t.auto_confirm, t.confirmation, (SELECT name FROM tenant) AS company, t.add_meet, t.book_on,
              t.manage_capacity, t.confirm_over_pct, t.max_guests, t.create_lead, ${QUESTIONS_SQL}
         FROM appt_type t WHERE t.id = $1 AND t.is_active`,
      [typeId],
    )).rows[0];
    if (!t) throw new UserError("This kind of appointment isn't available.");
    if (guests.length > t.max_guests) throw new UserError(t.max_guests ? `At most ${t.max_guests} guests.` : "This appointment doesn't take guests.");
    const answers = answersFor(t.questions as Question[], d.answers, !by);
    const link = d.link ? (await tx.query("SELECT id, staff_id FROM appt_link WHERE code = $1 AND type_id = $2", [d.link, typeId])).rows[0] as { id: string; staff_id: string | null } | undefined : undefined;
    const day = (await tx.query("SELECT ($1::timestamptz AT TIME ZONE $2)::date::text AS d", [starts, t.timezone])).rows[0].d as string;
    const pick = t.book_on === "staff" ? link?.staff_id ?? (t.assign === "visitor" || by ? d.staffId : undefined) : undefined;
    const seats = t.book_on === "resources" && t.manage_capacity ? d.seats : 1;
    const slot = (await freeSlotsTx(tx, typeId, day, { busy, onlyStaff: pick ?? undefined, seats, relax: !!by })).find((s) => new Date(s.starts_at).toISOString() === starts);
    if (!slot) throw new UserError(seats > 1 ? "Sorry, there is no longer room for that many people at that time. Please choose another." : "Sorry, that time was just taken or is no longer open. Please choose another.");
    let staffId: string;
    let resourceId: string | null = null;
    let status: BookingStatus = t.auto_confirm ? "confirmed" : "pending";
    if (t.book_on === "resources") {
      const r = slot.resources[0]!;
      resourceId = r.id;
      staffId = slot.staff_ids[0]!;
      // Past the threshold, a resource's bookings wait for a person to confirm them.
      if (status === "confirmed" && t.confirm_over_pct && (r.capacity - r.free + seats) * 100 > t.confirm_over_pct * r.capacity) status = "pending";
    } else {
      // The free person with the fewest bookings that day, then by name.
      staffId = (await tx.query(
        `SELECT s.id FROM unnest($1::uuid[]) AS s(id) JOIN app_user u ON u.id = s.id
          ORDER BY (SELECT count(*) FROM appt_booking b WHERE b.staff_id = s.id AND b.status <> 'cancelled' AND (b.starts_at AT TIME ZONE $2)::date = $3::date), u.name LIMIT 1`,
        [slot.staff_ids, t.timezone, day],
      )).rows[0].id as string;
    }
    if (by && !(await can(tx, by, catalogue, BOOKING, "create")) && staffId !== by.userId) throw new ForbiddenError(BOOKING, "create");
    const staff = (await tx.query("SELECT name, email FROM app_user WHERE id = $1", [staffId])).rows[0] as { name: string; email: string | null };
    const resource = resourceId ? (await tx.query("SELECT name FROM appt_resource WHERE id = $1", [resourceId])).rows[0].name as string : null;
    const ends = new Date(slot.ends_at).toISOString();
    const how = by ? `Booked by ${(await tx.query("SELECT name FROM app_user WHERE id = $1", [by.userId])).rows[0]?.name ?? "staff"} for ${d.name} <${d.email}>` : `Booked online by ${d.name} <${d.email}>`;
    const about = [how, d.phone ? `Phone: ${d.phone}` : null, seats > 1 ? `People: ${seats}` : null, resource ? `Resource: ${resource}` : null, guests.length ? `Guests: ${guests.join(", ")}` : null, d.note,
      ...answers.map((a) => `${a.question}: ${a.answer}`)].filter(Boolean).join("\n");
    // A person's booking is a meeting on their calendar; a resource booking is kept on the resource only, so it doesn't make the contact busy.
    const ev = resourceId ? null : (await tx.query(
      "INSERT INTO cal_event (tenant_id, title, starts_at, ends_at, location, description, organizer_id, visibility) VALUES ($1,$2,$3,$4,$5,$6,$7,'private') RETURNING id",
      [tenantId, `${t.name}: ${d.name}`, starts, ends, t.location, about, staffId],
    )).rows[0];
    if (ev) await tx.query("INSERT INTO cal_attendee (tenant_id, event_id, user_id, status) VALUES ($1,$2,$3,'accepted')", [tenantId, ev.id, staffId]);
    const bookingId = (await tx.query(
      `INSERT INTO appt_booking (tenant_id, type_id, event_id, staff_id, name, email, phone, note, starts_at, ends_at, token_hash, status, answers, confirmed_at, resource_id, seats, guests, link_id, booked_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb, CASE WHEN $12 = 'confirmed' THEN now() END, $14, $15, $16, $17, $18) RETURNING id`,
      [tenantId, typeId, ev?.id ?? null, staffId, d.name, d.email, d.phone, d.note, starts, ends, sha256(secret), status, JSON.stringify(answers), resourceId, seats, guests, link?.id ?? null, by?.userId ?? null],
    )).rows[0].id as string;
    const local = (await tx.query("SELECT to_char($1::timestamptz AT TIME ZONE $2, 'Dy DD Mon YYYY HH24:MI') AS w", [starts, t.timezone])).rows[0].w as string;
    const cancel = `${baseUrl}/book/cancel/${tenantId}.${secret}`;
    const where = [resource, t.location].filter(Boolean).join(", ");
    const at = where ? ` at ${where}` : "";
    const party = seats > 1 ? ` for ${seats} people` : "";
    const withWhom = resourceId ? "" : ` with ${staff.name}`;
    await queueMail(tx, tenantId, status === "confirmed"
      ? { to: d.email, subject: `Booked: ${t.name} on ${local}`, text: `Hello ${d.name},\n\nYour ${t.name} with ${t.company} is booked for ${local} (${t.timezone})${party}${withWhom}${at}.${t.confirmation ? `\n\n${t.confirmation}` : ""}\n\nNeed to cancel? Use this link:\n${cancel}\n` }
      : { to: d.email, subject: `Requested: ${t.name} on ${local}`, text: `Hello ${d.name},\n\nWe have your request for ${t.name} with ${t.company} on ${local} (${t.timezone})${party}. We will email you when it is confirmed.\n\nChanged your mind? Use this link:\n${cancel}\n` });
    for (const g of guests) {
      await queueMail(tx, tenantId, { to: g, subject: `${d.name} invited you: ${t.name} on ${local}`, text: `Hello,\n\n${d.name} booked ${t.name} with ${t.company} for ${local} (${t.timezone})${at} and added you as a guest.${status === "pending" ? " It still has to be confirmed." : ""}\n` });
    }
    if (staff.email) {
      await queueMail(tx, tenantId, {
        to: staff.email, subject: `${status === "confirmed" ? "New booking" : "To confirm"}: ${t.name} with ${d.name}`,
        text: `${d.name} <${d.email}>${d.phone ? `, ${d.phone}` : ""} booked ${t.name} for ${local} (${t.timezone})${party}${resource ? ` on ${resource}` : ""}.${status === "pending" ? " Please confirm it in Appointments." : ""}${d.note ? `\n\n${d.note}` : ""}${answers.length ? `\n\n${answers.map((a) => `${a.question}: ${a.answer}`).join("\n")}` : ""}`,
      });
    }
    // Apps that react (a lead in the CRM) act as the person who booked it, or the company's first user for a visitor.
    const actor = by ?? await (async () => {
      const first = (await tx.query("SELECT id FROM app_user WHERE is_active ORDER BY created_at LIMIT 1")).rows[0];
      return first ? { tenantId, userId: first.id as string } : null;
    })();
    if (actor) {
      await emit(tx, actor, "appointments.booked", {
        bookingId, typeId, typeName: t.name as string, name: d.name, email: d.email, phone: d.phone, note: d.note, answers, startsAt: starts, local, timezone: t.timezone as string,
        staffId, createLead: !!t.create_lead,
      });
    }
    return { bookingId, staffId, title: `${t.name}: ${d.name}`, location: t.location as string | null, meet: t.add_meet as boolean, ends, status, about, resource: !!resourceId };
  }).catch((e) => {
    // Two people taking one person's slot in the same instant: the database refuses the second.
    if (uniqueViolation(e) !== null) throw new UserError("Sorry, that time was just taken. Please choose another.");
    throw e;
  });
  // The booking stands whatever Google says: the event (with its invitation and Meet link) is added afterwards. A booking waiting for
  // confirmation gets none yet, so the visitor is not invited to something nobody has agreed to; confirmBooking adds it.
  if (made.status === "confirmed" && !made.resource) {
    const g = await googleCreateEvent(tenantId, made.staffId, {
      title: made.title, description: made.about, location: made.location,
      startsAt: starts, endsAt: made.ends, guestEmail: d.email, guestName: d.name, meet: made.meet, requestId: made.bookingId,
    }, fetcher);
    if (g) await withTenant(tenantId, (tx) => tx.query("UPDATE appt_booking SET google_event_id = $2, meet_url = $3 WHERE id = $1", [made.bookingId, g.id, g.meetUrl]));
  }
  return { ...made, token: `${tenantId}.${secret}`, starts };
}

/** A visitor books on the public page. */
export async function bookSlot(tenantId: string, typeId: string, raw: BookInput, baseUrl: string, fetcher?: Fetcher): Promise<{ token: string; starts_at: string; status: BookingStatus; bookingId: string }> {
  const m = await bookCore(tenantId, typeId, raw, baseUrl, fetcher, null);
  return { token: m.token, starts_at: m.starts, status: m.status, bookingId: m.bookingId };
}

/**
 * Staff book for a customer (on the phone, at the desk): any free time inside the kind's hours, without the visitor's notice and booking-window limits.
 * Managers book with anyone; a person who takes the kind books with themselves. Required questions may be left blank.
 */
export async function bookForCustomer(ctx: Ctx, typeId: string, raw: BookInput, baseUrl: string, fetcher?: Fetcher): Promise<{ id: string; status: BookingStatus }> {
  if (!UUID.test(typeId)) throw new UserError("That kind of appointment isn't available.");
  await withTenant(ctx.tenantId, (tx) => assertCan(tx, ctx, catalogue, BOOKING, "read"));
  const m = await bookCore(ctx.tenantId, typeId, raw, baseUrl, fetcher, ctx);
  return { id: m.bookingId, status: m.status };
}

/** Free times for staff booking for a customer: the same as visitors see, without the notice and booking-window limits. */
export async function staffSlots(ctx: Ctx, typeId: string, day: string, opts: { staffId?: string; seats?: number } = {}, fetcher?: Fetcher): Promise<Slot[]> {
  if (!DAY.test(day) || !UUID.test(typeId)) return [];
  await withTenant(ctx.tenantId, (tx) => assertCan(tx, ctx, catalogue, BOOKING, "read"));
  const busy = await busyOn(ctx.tenantId, typeId, day, fetcher, opts.staffId);
  return withTenant(ctx.tenantId, (tx) => freeSlotsTx(tx, typeId, day, { busy, onlyStaff: opts.staffId, seats: opts.seats, relax: true }));
}

// ---------------------------------------------------------------- shared links

export interface ShareLink {
  id: string; code: string; type_id: string; type_name: string; slug: string; one_off: boolean; staff_id: string | null; staff_name: string | null;
  created_by: string; created_by_name: string; created_at: string; bookings: number; slots: CustomSlot[]; timezone: string;
}

const LINK_SELECT = `SELECT l.id, l.code, l.type_id, t.name AS type_name, t.slug, t.one_off, l.staff_id, su.name AS staff_name, l.created_by, cu.name AS created_by_name, l.created_at::text, t.timezone,
                            (SELECT count(*)::int FROM appt_booking b WHERE b.link_id = l.id AND b.status <> 'cancelled') AS bookings, ${SLOTS_SQL}
                       FROM appt_link l JOIN appt_type t ON t.id = l.type_id LEFT JOIN app_user su ON su.id = l.staff_id JOIN app_user cu ON cu.id = l.created_by`;

export async function listLinks(ctx: Ctx, f: { mine?: boolean } = {}): Promise<ShareLink[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, TYPE, "read");
    return (await tx.query(`${LINK_SELECT} WHERE ($1::uuid IS NULL OR l.created_by = $1) ORDER BY l.created_at DESC LIMIT 300`, [f.mine ? ctx.userId : null])).rows as ShareLink[];
  });
}

/** Who may share a kind: managers, and the people who take it (for themselves). */
async function assertCanShare(tx: Tx, ctx: Ctx, typeId: string, staffId: string | null): Promise<void> {
  await assertCan(tx, ctx, catalogue, TYPE, "read");
  if (await can(tx, ctx, catalogue, TYPE, "write")) return;
  const onKind = (await tx.query("SELECT 1 FROM appt_type_staff WHERE type_id = $1 AND user_id = $2", [typeId, ctx.userId])).rowCount;
  if (onKind && (staffId === null || staffId === ctx.userId)) return;
  throw new ForbiddenError(TYPE, "write");
}

const newCode = () => randomBytes(8).toString("hex").slice(0, 12);

/** A link to a kind with one person preselected (or nobody: the usual page), counted on the shared links list. */
export async function createShareLink(ctx: Ctx, typeId: string, staffId: string | null = null): Promise<ShareLink> {
  if (!UUID.test(typeId) || (staffId !== null && !UUID.test(staffId))) throw new UserError("That kind of appointment isn't available.");
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCanShare(tx, ctx, typeId, staffId);
    if (staffId && !(await tx.query("SELECT 1 FROM appt_type_staff WHERE type_id = $1 AND user_id = $2", [typeId, staffId])).rowCount) throw new UserError("That person doesn't take this kind of appointment.");
    const id = (await tx.query("INSERT INTO appt_link (tenant_id, code, type_id, staff_id, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.tenantId, newCode(), typeId, staffId, ctx.userId])).rows[0].id;
    return (await tx.query(`${LINK_SELECT} WHERE l.id = $1`, [id])).rows[0] as ShareLink;
  });
}

const oneOffInput = z.object({
  typeId: z.string().uuid("Choose a kind of appointment."),
  staffId: z.string().uuid().optional().or(blankToUndef),
  slots: z.array(z.object({ start: z.string().regex(LOCAL, "Enter a date and time."), end: z.string().regex(LOCAL, "Enter a date and time.") })).min(1, "Choose at least one time.").max(20, "At most 20 times."),
});

/**
 * A one-off link: a few chosen times of one kind, sent to someone. It is a custom-schedule copy of the kind kept off the board, with the person
 * preselected, and it stops offering a time once it is booked.
 */
export async function createOneOffLink(ctx: Ctx, raw: z.input<typeof oneOffInput>): Promise<ShareLink> {
  const d = check(oneOffInput, raw, UserError);
  const slots = [...d.slots].sort((a, b) => a.start.localeCompare(b.start));
  for (const [i, x] of slots.entries()) {
    if (x.end <= x.start) throw new UserError("Each time must end after it starts.");
    if (slots[i + 1] && slots[i + 1]!.start < x.end) throw new UserError("Two of the times overlap.");
  }
  return withTenant(ctx.tenantId, async (tx) => {
    const staffId = d.staffId ?? ctx.userId;
    await assertCanShare(tx, ctx, d.typeId, staffId);
    const base = (await tx.query("SELECT * FROM appt_type WHERE id = $1 AND book_on = 'staff' AND NOT one_off", [d.typeId])).rows[0];
    if (!base) throw new UserError("Choose a kind booked with a person.");
    if (!(await tx.query("SELECT 1 FROM app_user WHERE id = $1 AND is_active", [staffId])).rowCount) throw new UserError("That person isn't available.");
    const code = newCode();
    const typeId = (await tx.query(
      `INSERT INTO appt_type (tenant_id, name, slug, description, location, staff_id, duration_minutes, buffer_minutes, min_notice_hours, max_days_ahead, timezone, is_active, add_meet,
                              intro, confirmation, min_cancel_hours, assign, auto_confirm, schedule, book_on, max_guests, reminder_hours, ask_rating, create_lead, one_off, created_by)
       SELECT tenant_id, name, $2, description, location, $3, duration_minutes, 0, 0, 365, timezone, true, add_meet,
              intro, confirmation, min_cancel_hours, 'auto', true, 'custom', 'staff', max_guests, reminder_hours, ask_rating, create_lead, true, $4
         FROM appt_type WHERE id = $1 RETURNING id`,
      [d.typeId, `x-${code}`, staffId, ctx.userId],
    )).rows[0].id as string;
    await tx.query("INSERT INTO appt_type_staff (tenant_id, type_id, user_id) VALUES ($1,$2,$3)", [ctx.tenantId, typeId, staffId]);
    await tx.query("INSERT INTO appt_question (tenant_id, type_id, seq, label, kind, options, required) SELECT tenant_id, $2, seq, label, kind, options, required FROM appt_question WHERE type_id = $1", [d.typeId, typeId]);
    await replaceSlotsTx(tx, ctx.tenantId, typeId, slots, base.timezone as string);
    if ((await tx.query("SELECT 1 FROM appt_slot WHERE type_id = $1 AND starts_at <= now()", [typeId])).rowCount) throw new UserError("Choose times that are still to come.");
    const id = (await tx.query("INSERT INTO appt_link (tenant_id, code, type_id, staff_id, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [ctx.tenantId, code, typeId, staffId, ctx.userId])).rows[0].id;
    return (await tx.query(`${LINK_SELECT} WHERE l.id = $1`, [id])).rows[0] as ShareLink;
  });
}

/** Remove a shared link; bookings made through it stay. A one-off link's kind is switched off with it. */
export async function deleteShareLink(ctx: Ctx, id: string): Promise<void> {
  if (!UUID.test(id)) return;
  await withTenant(ctx.tenantId, async (tx) => {
    const l = (await tx.query("SELECT l.type_id, l.staff_id, l.created_by, t.one_off FROM appt_link l JOIN appt_type t ON t.id = l.type_id WHERE l.id = $1", [id])).rows[0];
    if (!l) return;
    if (l.created_by !== ctx.userId) await assertCan(tx, ctx, catalogue, TYPE, "write");
    else await assertCan(tx, ctx, catalogue, TYPE, "read");
    await tx.query("DELETE FROM appt_link WHERE id = $1", [id]);
    if (l.one_off) await tx.query("UPDATE appt_type SET is_active = false WHERE id = $1", [l.type_id]);
  });
}

/** Where a shared link leads: the kind's page, with its person preselected. Nothing for a wrong or removed link. */
export async function resolveLink(tenantId: string | null, code: string): Promise<{ slug: string; staffId: string | null } | null> {
  if (!tenantId || !/^[a-z0-9]{8,16}$/.test(code)) return null;
  return withTenant(tenantId, async (tx) => {
    const r = (await tx.query("SELECT t.slug, l.staff_id FROM appt_link l JOIN appt_type t ON t.id = l.type_id WHERE l.code = $1 AND t.is_active", [code])).rows[0];
    return r ? { slug: r.slug as string, staffId: (r.staff_id as string | null) ?? null } : null;
  });
}

/** The kinds a company publishes, for its booking index page. */
export async function publicTypes(tenantId: string | null): Promise<{ company: string; types: { slug: string; name: string; description: string | null; duration_minutes: number; location: string | null }[] } | null> {
  if (!tenantId) return null;
  return withTenant(tenantId, async (tx) => ({
    company: (await tx.query("SELECT name FROM tenant")).rows[0]?.name as string,
    types: (await tx.query("SELECT slug, name, description, duration_minutes, location FROM appt_type WHERE is_active AND NOT one_off ORDER BY name")).rows,
  }));
}

export interface CancelView {
  company: string; type_name: string; name: string; starts_at: string; timezone: string; status: BookingStatus; past: boolean;
  staff_name: string; location: string | null; confirmation: string | null; meet_url: string | null; can_cancel: boolean; min_cancel_hours: number;
  resource_name: string | null; seats: number; guests: string[];
}

export async function viewBooking(token: string): Promise<CancelView | null> {
  const p = parts(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const r = (await tx.query(
      `SELECT (SELECT name FROM tenant) AS company, t.name AS type_name, b.name, b.starts_at::text, t.timezone, b.status, (b.starts_at < now()) AS past,
              u.name AS staff_name, t.location, t.confirmation, b.meet_url, t.min_cancel_hours, r.name AS resource_name, b.seats, b.guests,
              (b.status <> 'cancelled' AND b.starts_at >= now() + make_interval(hours => t.min_cancel_hours)) AS can_cancel
         FROM appt_booking b JOIN appt_type t ON t.id = b.type_id JOIN app_user u ON u.id = b.staff_id LEFT JOIN appt_resource r ON r.id = b.resource_id
        WHERE b.token_hash = $1`,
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
      `SELECT b.status, b.name, b.email, b.phone, b.note, b.answers, b.staff_id, b.starts_at::text, b.ends_at::text, b.starts_at < now() AS past, t.add_meet, b.resource_id, b.guests,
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
    for (const g of b.guests as string[]) await queueMail(tx, ctx.tenantId, { to: g, subject: `Confirmed: ${b.type_name} on ${b.local}`, text: `Hello,\n\nThe ${b.type_name} with ${b.company} on ${b.local} (${b.timezone}) that ${b.name} invited you to is confirmed.\n` });
    return b as { name: string; email: string; phone: string | null; note: string | null; answers: Answer[]; staff_id: string; starts_at: string; ends_at: string; add_meet: boolean; type_name: string; location: string | null; resource_id: string | null };
  });
  if (b.resource_id) return;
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

// ---------------------------------------------------------------- reminders and ratings (run by the job runner)

const siteUrl = () => process.env.MELOO_BASE_URL ?? "http://localhost:3001";

/**
 * Email a reminder for each confirmed booking now inside its kind's reminder window, to the customer and their guests. A booking is claimed (reminded_at)
 * in the same transaction that queues the mail, so a runner that fires every minute sends one reminder. Bookings made inside the window are skipped:
 * their booking mail has just told them.
 */
export async function sendReminders(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const rows = (await tx.query(
      `UPDATE appt_booking b SET reminded_at = now() FROM appt_type t
        WHERE t.id = b.type_id AND b.status = 'confirmed' AND b.reminded_at IS NULL AND t.reminder_hours IS NOT NULL
          AND b.starts_at > now() AND b.starts_at <= now() + make_interval(hours => t.reminder_hours)
          AND b.created_at <= b.starts_at - make_interval(hours => t.reminder_hours)
        RETURNING b.name, b.email, b.guests, b.meet_url, t.name AS type_name, t.location, t.timezone, (SELECT name FROM tenant) AS company,
                  to_char(b.starts_at AT TIME ZONE t.timezone, 'Dy DD Mon YYYY HH24:MI') AS local, (SELECT name FROM appt_resource r WHERE r.id = b.resource_id) AS resource`,
    )).rows as { name: string; email: string; guests: string[]; meet_url: string | null; type_name: string; location: string | null; timezone: string; company: string; local: string; resource: string | null }[];
    for (const r of rows) {
      const where = [r.resource, r.location].filter(Boolean).join(", ");
      const text = `Hello ${r.name},\n\nA reminder: your ${r.type_name} with ${r.company} is on ${r.local} (${r.timezone})${where ? ` at ${where}` : ""}.${r.meet_url ? `\n\nJoin the video call: ${r.meet_url}` : ""}\n\nNeed to cancel? Use the link in your booking email.\n`;
      await queueMail(tx, tenantId, { to: r.email, subject: `Reminder: ${r.type_name} on ${r.local}`, text });
      for (const g of r.guests) await queueMail(tx, tenantId, { to: g, subject: `Reminder: ${r.type_name} on ${r.local}`, text: `Hello,\n\nA reminder: the ${r.type_name} with ${r.company} that ${r.name} invited you to is on ${r.local} (${r.timezone})${where ? ` at ${where}` : ""}.\n` });
    }
    return rows.length;
  });
}

/**
 * Once an appointment of a kind that asks for ratings is over, email the customer a private link to rate it (one to five stars and a comment).
 * Only appointments that ended in the last week; the link's secret is made here and only its hash is kept.
 */
export async function sendRatingRequests(tenantId: string): Promise<number> {
  return withTenant(tenantId, async (tx) => {
    const rows = (await tx.query(
      `SELECT b.id, b.name, b.email, t.name AS type_name, (SELECT name FROM tenant) AS company
         FROM appt_booking b JOIN appt_type t ON t.id = b.type_id
        WHERE t.ask_rating AND b.status = 'confirmed' AND b.rating_sent_at IS NULL AND b.rating IS NULL AND b.ends_at < now() AND b.ends_at > now() - interval '7 days'
        ORDER BY b.ends_at LIMIT 100 FOR UPDATE OF b SKIP LOCKED`,
    )).rows as { id: string; name: string; email: string; type_name: string; company: string }[];
    for (const r of rows) {
      const secret = randomBytes(24).toString("base64url");
      await tx.query("UPDATE appt_booking SET rating_sent_at = now(), rating_token_hash = $2 WHERE id = $1", [r.id, sha256(secret)]);
      await queueMail(tx, tenantId, {
        to: r.email, subject: `How was your ${r.type_name}?`,
        text: `Hello ${r.name},\n\nThank you for coming to ${r.company}. How was your ${r.type_name}? It takes a few seconds:\n${siteUrl()}/book/rate/${tenantId}.${secret}\n`,
      });
    }
    return rows.length;
  });
}

export interface RatingView { company: string; type_name: string; name: string; local: string; timezone: string; rating: number | null; rating_note: string | null }

export async function viewRating(token: string): Promise<RatingView | null> {
  const p = parts(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => (await tx.query(
    `SELECT (SELECT name FROM tenant) AS company, t.name AS type_name, b.name, to_char(b.starts_at AT TIME ZONE t.timezone, 'Dy DD Mon YYYY HH24:MI') AS local, t.timezone, b.rating, b.rating_note
       FROM appt_booking b JOIN appt_type t ON t.id = b.type_id WHERE b.rating_token_hash = $1`,
    [sha256(p[1])],
  )).rows[0] as RatingView | undefined ?? null);
}

/** The customer rates their appointment with the link from the rating mail; they may change it for 30 days after the request. */
export async function rateWithToken(token: string, rating: number, note?: string | null): Promise<void> {
  const p = parts(token);
  if (!p) throw new UserError("This link isn't valid.");
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new UserError("Choose from one to five stars.");
  const text = (note ?? "").trim();
  if (text.length > 1000) throw new UserError("Keep the comment under 1000 characters.");
  await withTenant(p[0], async (tx) => {
    const b = (await tx.query("SELECT id, rating_sent_at < now() - interval '30 days' AS old FROM appt_booking WHERE rating_token_hash = $1 FOR UPDATE", [sha256(p[1])])).rows[0];
    if (!b) throw new UserError("This link isn't valid.");
    if (b.old) throw new UserError("This link has expired.");
    await tx.query("UPDATE appt_booking SET rating = $2, rating_note = $3, rated_at = now() WHERE id = $1", [b.id, rating, text || null]);
  });
}

export interface RatingSummary { type_id: string; type_name: string; ratings: number; average: string; stars: number[] }

/** Average stars per kind, and how many of each, worked out in the database. */
export async function ratingSummary(ctx: Ctx): Promise<RatingSummary[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOOKING, "read");
    return (await tx.query(
      `SELECT t.id AS type_id, t.name AS type_name, count(*)::int AS ratings, round(avg(b.rating), 1)::text AS average,
              ARRAY[count(*) FILTER (WHERE b.rating = 1), count(*) FILTER (WHERE b.rating = 2), count(*) FILTER (WHERE b.rating = 3), count(*) FILTER (WHERE b.rating = 4), count(*) FILTER (WHERE b.rating = 5)]::int[] AS stars
         FROM appt_booking b JOIN appt_type t ON t.id = b.type_id WHERE b.rating IS NOT NULL GROUP BY t.id, t.name ORDER BY t.name`,
    )).rows as RatingSummary[];
  });
}

export type StatsBy = "type" | "staff" | "resource" | "month" | "weekday" | "status";
export interface StatsRow { key: string; bookings: number; confirmed: number; pending: number; cancelled: number; people: number }

/** Bookings counted by kind, person, resource, month, weekday or status (on each kind's clock), for the bookings report. */
export async function bookingStats(ctx: Ctx, by: StatsBy, f: { dayFrom?: string; dayTo?: string } = {}): Promise<StatsRow[]> {
  const KEY: Record<StatsBy, string> = {
    type: "t.name", staff: "u.name", resource: "COALESCE(r.name, '—')", status: "b.status",
    month: "to_char(b.starts_at AT TIME ZONE t.timezone, 'YYYY-MM')", weekday: "to_char(b.starts_at AT TIME ZONE t.timezone, 'ID Dy')",
  };
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, BOOKING, "read");
    const params: unknown[] = [];
    const w = ["TRUE"];
    if (f.dayFrom && DAY.test(f.dayFrom)) w.push(`(b.starts_at AT TIME ZONE t.timezone)::date >= $${params.push(f.dayFrom)}::date`);
    if (f.dayTo && DAY.test(f.dayTo)) w.push(`(b.starts_at AT TIME ZONE t.timezone)::date <= $${params.push(f.dayTo)}::date`);
    return (await tx.query(
      `SELECT ${KEY[by]} AS key, count(*)::int AS bookings, count(*) FILTER (WHERE b.status = 'confirmed')::int AS confirmed,
              count(*) FILTER (WHERE b.status = 'pending')::int AS pending, count(*) FILTER (WHERE b.status = 'cancelled')::int AS cancelled,
              COALESCE(sum(b.seats + cardinality(b.guests)) FILTER (WHERE b.status <> 'cancelled'), 0)::int AS people
         FROM appt_booking b JOIN appt_type t ON t.id = b.type_id JOIN app_user u ON u.id = b.staff_id LEFT JOIN appt_resource r ON r.id = b.resource_id
        WHERE ${w.join(" AND ")} GROUP BY 1 ORDER BY 1`,
      params,
    )).rows as StatsRow[];
  });
}
