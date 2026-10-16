import { randomBytes } from "node:crypto";
import { z } from "zod";
import { withTenant } from "@/platform/db/tx";
import { deleteRow, getRow, insertRow, updateRow } from "@/platform/data/crud";
import { check } from "@/platform/data/validate";
import { UserError } from "@/platform/errors";
import { queueMail } from "@/platform/mail/outbox";
import { assertCan, type Ctx } from "@/platform/security/authorize";
import { catalogue } from "../index";

const EVENT = "events.event";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface Event { id: string; name: string; starts_at: string; ends_at: string; location: string | null; description: string | null; capacity: number | null; registration_open: boolean; public_token: string; created_by: string; created_at: string }
export interface EventRow extends Event { registered: number; attended: number }
export interface Registration { id: string; name: string; email: string; ticket_code: string; status: "registered" | "attended" | "cancelled"; registered_at: string; checked_in_at: string | null }

const stamp = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a date and time.");
const input = z.object({
  name: z.string().trim().min(1, "Name the event.").max(160),
  startsAt: stamp,
  endsAt: stamp,
  location: z.string().trim().max(200).optional().transform((v) => v || null),
  description: z.string().trim().max(4000).optional().transform((v) => v || null),
  capacity: z.union([z.coerce.number().int().min(1, "Capacity must be at least 1.").max(100000), z.literal(""), z.null(), z.undefined()]).transform((v) => (v === "" || v === null || v === undefined ? null : v)).optional(),
});
export type EventInput = z.input<typeof input>;

export async function createEvent(ctx: Ctx, raw: EventInput): Promise<Event> {
  const d = check(input, raw, UserError);
  if (Date.parse(d.endsAt) < Date.parse(d.startsAt)) throw new UserError("An event can't end before it starts.");
  return withTenant(ctx.tenantId, (tx) => insertRow<Event>(tx, ctx, catalogue, EVENT, { name: d.name, starts_at: d.startsAt, ends_at: d.endsAt, location: d.location ?? null, description: d.description ?? null, capacity: d.capacity ?? null, public_token: randomBytes(18).toString("base64url"), created_by: ctx.userId }));
}

export async function updateEvent(ctx: Ctx, id: string, raw: EventInput): Promise<Event> {
  const d = check(input, raw, UserError);
  if (Date.parse(d.endsAt) < Date.parse(d.startsAt)) throw new UserError("An event can't end before it starts.");
  return withTenant(ctx.tenantId, async (tx) => {
    if (d.capacity) {
      const n = await tx.query("SELECT count(*)::int AS n FROM ev_registration WHERE event_id = $1 AND status <> 'cancelled'", [id]);
      if (n.rows[0].n > d.capacity) throw new UserError(`${n.rows[0].n} people are already registered, which is more than ${d.capacity}.`);
    }
    return updateRow<Event>(tx, ctx, catalogue, EVENT, id, { name: d.name, starts_at: d.startsAt, ends_at: d.endsAt, location: d.location ?? null, description: d.description ?? null, capacity: d.capacity ?? null });
  });
}

export async function setRegistrationOpen(ctx: Ctx, id: string, open: boolean): Promise<Event> {
  return withTenant(ctx.tenantId, (tx) => updateRow<Event>(tx, ctx, catalogue, EVENT, id, { registration_open: open }));
}

export const deleteEvent = (ctx: Ctx, id: string) => withTenant(ctx.tenantId, (tx) => deleteRow(tx, ctx, catalogue, EVENT, id));

export async function listEvents(ctx: Ctx): Promise<EventRow[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await assertCan(tx, ctx, catalogue, EVENT, "read");
    return (await tx.query(
      `SELECT e.id, e.name, e.starts_at::text, e.ends_at::text, e.location, e.description, e.capacity, e.registration_open, e.public_token, e.created_by, e.created_at::text,
              (SELECT count(*)::int FROM ev_registration r WHERE r.event_id = e.id AND r.status <> 'cancelled') AS registered,
              (SELECT count(*)::int FROM ev_registration r WHERE r.event_id = e.id AND r.status = 'attended') AS attended
         FROM ev_event e ORDER BY e.starts_at DESC`,
    )).rows as EventRow[];
  });
}

export async function getEvent(ctx: Ctx, id: string): Promise<EventRow & { tenantId: string }> {
  const e = (await listEvents(ctx)).find((x) => x.id === id);
  if (!e) throw new UserError("That event doesn't exist.");
  return { ...e, tenantId: ctx.tenantId };
}

export const publicPath = (tenantId: string, token: string): string => `/e/${tenantId}.${token}`;

export async function listRegistrations(ctx: Ctx, eventId: string): Promise<Registration[]> {
  return withTenant(ctx.tenantId, async (tx) => {
    await getRow(tx, ctx, catalogue, EVENT, eventId);
    return (await tx.query("SELECT id, name, email, ticket_code, status, registered_at::text, checked_in_at::text FROM ev_registration WHERE event_id = $1 ORDER BY (status = 'cancelled'), name", [eventId])).rows as Registration[];
  });
}

const ticket = () => randomBytes(5).toString("hex").toUpperCase(); // 10 characters, easy to read out at the door

/** Check someone in by ticket code (what they show at the door). A ticket works once, and a cancelled one never. */
export async function checkIn(ctx: Ctx, eventId: string, code: string): Promise<Registration> {
  const c = code.trim().toUpperCase();
  if (!c) throw new UserError("Enter the ticket code.");
  return withTenant(ctx.tenantId, async (tx) => {
    await updateRow(tx, ctx, catalogue, EVENT, eventId, {});
    const r = (await tx.query("SELECT id, name, email, ticket_code, status, registered_at::text, checked_in_at::text FROM ev_registration WHERE event_id = $1 AND ticket_code = $2 FOR UPDATE", [eventId, c])).rows[0] as Registration | undefined;
    if (!r) throw new UserError("No ticket with that code for this event.");
    if (r.status === "cancelled") throw new UserError(`${r.name}'s registration was cancelled.`);
    if (r.status === "attended") throw new UserError(`${r.name} is already checked in (${(r.checked_in_at ?? "").slice(0, 16)}).`);
    const u = await tx.query("UPDATE ev_registration SET status = 'attended', checked_in_at = now() WHERE id = $1 RETURNING id, name, email, ticket_code, status, registered_at::text, checked_in_at::text", [r.id]);
    return u.rows[0] as Registration;
  });
}

export async function cancelRegistration(ctx: Ctx, registrationId: string): Promise<void> {
  await withTenant(ctx.tenantId, async (tx) => {
    const r = (await tx.query("SELECT event_id, status FROM ev_registration WHERE id = $1", [registrationId])).rows[0];
    if (!r) throw new UserError("That registration doesn't exist.");
    await updateRow(tx, ctx, catalogue, EVENT, r.event_id, {});
    if (r.status === "attended") throw new UserError("This person already attended.");
    await tx.query("UPDATE ev_registration SET status = 'cancelled' WHERE id = $1", [registrationId]);
  });
}

// ---------------------------------------------------------------- registering (no sign-in)

function split(token: string): [string, string] | null {
  const [t, s] = token.split(".");
  return t && s && UUID.test(t) ? [t, s] : null;
}

export interface PublicEvent { name: string; starts_at: string; ends_at: string; location: string | null; description: string | null; company: string; spotsLeft: number | null }

export async function viewPublicEvent(token: string): Promise<PublicEvent | null> {
  const p = split(token);
  if (!p) return null;
  return withTenant(p[0], async (tx) => {
    const e = (await tx.query(
      `SELECT e.name, e.starts_at::text, e.ends_at::text, e.location, e.description, (SELECT name FROM tenant) AS company,
              CASE WHEN e.capacity IS NULL THEN NULL ELSE greatest(e.capacity - (SELECT count(*) FROM ev_registration r WHERE r.event_id = e.id AND r.status <> 'cancelled'), 0)::int END AS "spotsLeft"
         FROM ev_event e WHERE e.public_token = $1 AND e.registration_open`,
      [p[1]],
    )).rows[0];
    return (e as PublicEvent | undefined) ?? null;
  });
}

/** Register a visitor and email them their ticket code. Full events and repeat addresses are refused with a plain message. */
export async function registerForEvent(token: string, input: { name: string; email: string }): Promise<{ ticket: string }> {
  const d = check(z.object({ name: z.string().trim().min(1, "Enter your name.").max(120), email: z.string().trim().toLowerCase().max(200).refine((v) => EMAIL.test(v), "Enter a valid email address.") }), input, UserError);
  const p = split(token);
  if (!p) throw new UserError("Registration is closed.");
  return withTenant(p[0], async (tx) => {
    const e = (await tx.query("SELECT id, name, starts_at::text, location, capacity FROM ev_event WHERE public_token = $1 AND registration_open FOR UPDATE", [p[1]])).rows[0];
    if (!e) throw new UserError("Registration is closed.");
    if (e.capacity !== null) {
      const n = await tx.query("SELECT count(*)::int AS n FROM ev_registration WHERE event_id = $1 AND status <> 'cancelled'", [e.id]);
      if (n.rows[0].n >= e.capacity) throw new UserError("Sorry, this event is full.");
    }
    if ((await tx.query("SELECT 1 FROM ev_registration WHERE event_id = $1 AND email = $2 AND status <> 'cancelled'", [e.id, d.email])).rowCount) throw new UserError("That email address is already registered.");
    const code = ticket();
    await tx.query("INSERT INTO ev_registration (tenant_id, event_id, name, email, ticket_code) VALUES ($1,$2,$3,$4,$5)", [p[0], e.id, d.name, d.email, code]);
    await queueMail(tx, p[0], { to: d.email, subject: `You are registered: ${e.name}`, text: `Hello ${d.name},\n\nYou are registered for ${e.name} on ${(e.starts_at as string).slice(0, 16)}${e.location ? ` at ${e.location}` : ""}.\n\nYour ticket code: ${code}\nShow it at the door.\n` });
    return { ticket: code };
  });
}
