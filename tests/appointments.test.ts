import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEvent, respond } from "../modules/calendar/service";
import { bookSlot, cancelBooking, cancelWithToken, deleteType, listBookings, listTypes, publicSlots, publicType, saveType, viewBooking } from "../modules/appointments/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, staff: Ctx, viewer: Ctx, typeId: string, monday: string;
const BASE = "https://shop.example";

/** The Monday at least a week ahead, as a date on the Dhaka clock. */
function nextMonday(): string {
  const d = new Date(Date.now() + 8 * 86400_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const local = (iso: string) => new Date(Date.parse(iso) + 6 * 3600_000).toISOString().slice(11, 16); // Asia/Dhaka is UTC+6, no daylight saving
const guest = (name: string, startsAt: string) => ({ name, email: `${name.toLowerCase()}@guest.test`, startsAt });

beforeAll(async () => {
  await freshDb();
  t = await newTenant("appt");
  await installModules(t, catalogue, ["appointments"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Appointments Manager", "Calendar Manager"].map(id));
  staff = await newUser(t, "sara");
  viewer = await newUser(t, "vic");
  await setUserRoles(boss, staff.userId, [id("Appointments Member"), id("Calendar Member")]);
  await setUserRoles(boss, viewer.userId, [id("Appointments Member")]);
  monday = nextMonday();
  const saved = await saveType(boss, {
    name: "Consultation", slug: "consult", staffId: staff.userId, durationMinutes: 30, bufferMinutes: 0, minNoticeHours: 4, maxDaysAhead: 60, location: "Gulshan office",
    hours: [{ weekday: 1, start: "09:00", end: "11:00" }, { weekday: 1, start: "14:00", end: "15:00" }],
  });
  typeId = saved.id;
});
afterAll(closePools);

describe("setting up a kind of appointment", () => {
  it("keeps the weekly hours, and only managers change them", async () => {
    const [k] = await listTypes(viewer);
    expect(k).toMatchObject({ name: "Consultation", slug: "consult", duration_minutes: 30, staff_name: expect.any(String), timezone: "Asia/Dhaka" });
    expect(k!.hours).toEqual([{ weekday: 1, start: "09:00", end: "11:00" }, { weekday: 1, start: "14:00", end: "15:00" }]);
    await expect(saveType(viewer, { name: "x", slug: "x", staffId: staff.userId, durationMinutes: 30 })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("refuses overlapping windows, an unknown time zone, a taken address and a silly length", async () => {
    const base = { name: "Other", slug: "other", staffId: staff.userId, durationMinutes: 30 };
    await expect(saveType(boss, { ...base, hours: [{ weekday: 2, start: "09:00", end: "12:00" }, { weekday: 2, start: "11:00", end: "13:00" }] })).rejects.toThrow("overlap");
    await expect(saveType(boss, { ...base, hours: [{ weekday: 2, start: "12:00", end: "09:00" }] })).rejects.toThrow("end after it starts");
    await expect(saveType(boss, { ...base, timezone: "Mars/Olympus" })).rejects.toThrow("time zone");
    await expect(saveType(boss, { ...base, slug: "consult" })).rejects.toThrow("already used");
    await expect(saveType(boss, { ...base, durationMinutes: 2 })).rejects.toBeInstanceOf(UserError);
    await expect(saveType(boss, { ...base, slug: "Has Spaces" })).rejects.toBeInstanceOf(UserError);
  });
});

describe("public booking", () => {
  it("offers the slots inside the hours, on the type's own clock, and none on days without hours", async () => {
    const slots = await publicSlots(t, typeId, monday);
    expect(slots.map((s) => local(s.starts_at))).toEqual(["09:00", "09:30", "10:00", "10:30", "14:00", "14:30"]);
    expect(await publicSlots(t, typeId, new Date(Date.parse(monday) + 86400_000).toISOString().slice(0, 10))).toEqual([]); // Tuesday
    expect(await publicSlots(t, typeId, "not-a-date")).toEqual([]);
    expect(await publicSlots(t, typeId, "2000-01-03")).toEqual([]); // in the past
    expect(await publicSlots(t, typeId, new Date(Date.now() + 120 * 86400_000).toISOString().slice(0, 10))).toEqual([]); // too far ahead
    expect(await publicType(null, "consult")).toBeNull();
    expect(await publicType(boss.tenantId, "nope")).toBeNull();
    expect(await publicType(boss.tenantId, "consult")).toMatchObject({ name: "Consultation", duration_minutes: 30, location: "Gulshan office" });
  });

  it("books a slot onto the staff member's calendar, mails both sides, and takes the slot away", async () => {
    const slot = (await publicSlots(t, typeId, monday))[1]!; // 09:30
    const booked = await bookSlot(t, typeId, { ...guest("Nadia", slot.starts_at), phone: "01700000000", note: "First visit" }, BASE);
    expect(booked.token.startsWith(`${t}.`)).toBe(true);
    const bookings = await listBookings(boss, {});
    expect(bookings[0]).toMatchObject({ name: "Nadia", status: "confirmed", staff_name: expect.any(String) });
    const events = await withTenant(t, async (tx) => (await tx.query("SELECT e.title, e.organizer_id, e.visibility FROM cal_event e")).rows);
    expect(events).toEqual([{ title: "Consultation: Nadia", organizer_id: staff.userId, visibility: "private" }]);
    const mail = await withTenant(t, async (tx) => (await tx.query("SELECT to_email, subject, body FROM outbox ORDER BY created_at")).rows);
    expect(mail).toHaveLength(2);
    expect(mail.map((m) => m.to_email)).toContain("nadia@guest.test");
    expect(mail.find((m) => m.to_email !== "nadia@guest.test")!.subject).toContain("New booking: Consultation with Nadia");
    expect(mail.find((m) => m.to_email === "nadia@guest.test")!.body).toContain(`${BASE}/book/cancel/${booked.token}`);
    expect((await publicSlots(t, typeId, monday)).map((s) => local(s.starts_at))).toEqual(["09:00", "10:00", "10:30", "14:00", "14:30"]);
    await expect(bookSlot(t, typeId, guest("Rafi", slot.starts_at), BASE)).rejects.toThrow("just taken");
  });

  it("refuses a time that isn't offered, a bad email and a missing name", async () => {
    const slot = (await publicSlots(t, typeId, monday))[0]!;
    await expect(bookSlot(t, typeId, guest("Odd", new Date(Date.parse(slot.starts_at) + 7 * 60_000).toISOString()), BASE)).rejects.toThrow("just taken or is no longer open");
    await expect(bookSlot(t, typeId, { ...guest("Mia", slot.starts_at), email: "nope" }, BASE)).rejects.toThrow("valid email");
    await expect(bookSlot(t, typeId, { ...guest("", slot.starts_at) }, BASE)).rejects.toBeInstanceOf(UserError);
  });

  it("keeps slots clear of the staff member's own meetings, unless they declined", async () => {
    const at = (h: number) => `${monday}T${String(h).padStart(2, "0")}:00:00Z`;
    // 10:00 to 10:59 on the Dhaka clock is 04:00 to 04:59 UTC: it covers the 10:00 and 10:30 slots.
    const ev = await createEvent(staff, { title: "Supplier call", startsAt: at(4), endsAt: `${monday}T04:59:00Z` });
    expect((await publicSlots(t, typeId, monday)).map((s) => local(s.starts_at))).toEqual(["09:00", "14:00", "14:30"]);
    await respond(staff, ev.id, "declined");
    expect((await publicSlots(t, typeId, monday)).map((s) => local(s.starts_at))).toEqual(["09:00", "10:00", "10:30", "14:00", "14:30"]);
  });

  it("lets only one of two people at the same moment have the slot", async () => {
    const slot = (await publicSlots(t, typeId, monday)).find((s) => local(s.starts_at) === "14:00")!;
    const results = await Promise.allSettled([bookSlot(t, typeId, guest("Karim", slot.starts_at), BASE), bookSlot(t, typeId, guest("Lina", slot.starts_at), BASE)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  });
});

describe("cancelling", () => {
  it("frees the slot and the calendar when the visitor uses their link, once only", async () => {
    const slot = (await publicSlots(t, typeId, monday)).find((s) => local(s.starts_at) === "10:00")!;
    const { token } = await bookSlot(t, typeId, guest("Omar", slot.starts_at), BASE);
    expect(await viewBooking(token)).toMatchObject({ name: "Omar", status: "confirmed", past: false });
    const eventsBefore = await withTenant(t, async (tx) => (await tx.query("SELECT 1 FROM cal_event WHERE title = 'Consultation: Omar'")).rowCount);
    expect(eventsBefore).toBe(1);
    await cancelWithToken(token);
    expect(await viewBooking(token)).toMatchObject({ status: "cancelled" });
    expect(await withTenant(t, async (tx) => (await tx.query("SELECT 1 FROM cal_event WHERE title = 'Consultation: Omar'")).rowCount)).toBe(0);
    expect((await publicSlots(t, typeId, monday)).map((s) => local(s.starts_at))).toContain("10:00");
    await expect(cancelWithToken(token)).rejects.toThrow("already cancelled");
    await expect(cancelWithToken(`${token}x`)).rejects.toThrow("isn't valid");
    await expect(cancelWithToken("junk")).rejects.toThrow("isn't valid");
    expect(await viewBooking("junk")).toBeNull();
  });

  it("can be done by staff, who need the manager role, and the kind can't be deleted once booked", async () => {
    const slot = (await publicSlots(t, typeId, monday)).find((s) => local(s.starts_at) === "10:30")!;
    await bookSlot(t, typeId, guest("Pia", slot.starts_at), BASE);
    const pia = (await listBookings(boss, { upcoming: true })).find((b) => b.name === "Pia")!;
    await expect(cancelBooking(viewer, pia.id)).rejects.toBeInstanceOf(ForbiddenError);
    await cancelBooking(boss, pia.id);
    await expect(cancelBooking(boss, pia.id)).rejects.toThrow("already cancelled");
    await expect(deleteType(boss, typeId)).rejects.toThrow("has bookings");
  });
});
