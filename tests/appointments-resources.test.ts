import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bookForCustomer, bookingStats, bookSlot, createOneOffLink, createShareLink, deleteShareLink, listBookings, listLinks, listTypes, publicSlots, publicType, publicTypes,
  ratingSummary, rateWithToken, resolveLink, saveResource, saveType, sendRatingRequests, sendReminders, setResourceActive, staffSlots, viewRating, listResources,
} from "../modules/appointments/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, ana: Ctx, ben: Ctx, viewer: Ctx, monday: string;
const BASE = "https://shop.example";

function nextMonday(): string {
  const d = new Date(Date.now() + 8 * 86400_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const local = (iso: string) => new Date(Date.parse(iso) + 6 * 3600_000).toISOString().slice(11, 16); // Asia/Dhaka, UTC+6
const guest = (name: string, startsAt: string, extra: Record<string, unknown> = {}) => ({ name, email: `${name.toLowerCase()}@guest.test`, startsAt, ...extra });
const mails = (to: string) => withTenant(t, async (tx) => (await tx.query("SELECT subject, body FROM outbox WHERE to_email = $1 ORDER BY created_at", [to])).rows as { subject: string; body: string }[]);
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  await freshDb();
  t = await newTenant("apptres");
  await installModules(t, catalogue, ["appointments", "crm"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Appointments Manager", "Calendar Manager"].map(id));
  ana = await newUser(t, "ana");
  ben = await newUser(t, "ben");
  viewer = await newUser(t, "vic");
  for (const u of [ana, ben]) await setUserRoles(boss, u.userId, [id("Appointments Member"), id("Calendar Member")]);
  await setUserRoles(boss, viewer.userId, [id("Appointments Member")]);
  monday = nextMonday();
});
afterAll(closePools);

describe("resources", () => {
  it("seats parties at the smallest table with room, shares tables up to capacity, and asks for confirmation past the threshold", async () => {
    await expect(saveResource(ana, { name: "Table 1", capacity: 2 })).rejects.toBeInstanceOf(ForbiddenError);
    const small = await saveResource(boss, { name: "Table 1", capacity: 2 });
    const big = await saveResource(boss, { name: "Table 2", capacity: 6 });
    await expect(saveResource(boss, { name: "table 1", capacity: 4 })).rejects.toThrow(/already a resource/);
    await expect(saveType(boss, { name: "Dinner", slug: "dinner", staffId: boss.userId, durationMinutes: 120, bookOn: "resources", hours: [] })).rejects.toThrow(/Choose the resources/);
    const k = await saveType(boss, {
      name: "Dinner", slug: "dinner", staffId: boss.userId, durationMinutes: 120, minNoticeHours: 0, maxDaysAhead: 60, bookOn: "resources", resourceIds: [small.id, big.id],
      manageCapacity: true, confirmOverPct: 80, hours: [{ weekday: 1, start: "19:00", end: "21:00" }],
    });
    expect(k.resources.map((r) => r.name)).toEqual(["Table 1", "Table 2"]);
    expect((await publicType(t, "dinner"))!.max_seats).toBe(6);
    const seven = (await publicSlots(t, k.id, monday, undefined, undefined, 4))[0]!;
    expect([local(seven.starts_at), seven.resources.map((r) => r.id)]).toEqual(["19:00", [big.id]]);
    // A party of four takes the six-seat table; a couple then gets the two-seat one; four more no longer fit anywhere.
    await bookSlot(t, k.id, guest("Ida", seven.starts_at, { seats: 4 }), BASE);
    await bookSlot(t, k.id, guest("Jon", seven.starts_at, { seats: 2 }), BASE);
    expect(await publicSlots(t, k.id, monday, undefined, undefined, 4)).toEqual([]);
    const two = (await publicSlots(t, k.id, monday, undefined, undefined, 2))[0]!;
    expect(two.resources.map((r) => [r.id, r.free])).toEqual([[big.id, 2]]);
    // 4 + 2 of 6 seats is past 80%: that booking waits for a person (as did the couple who filled the two-seat table).
    const r = await bookSlot(t, k.id, guest("Kai", seven.starts_at, { seats: 2 }), BASE);
    expect(r.status).toBe("pending");
    const all = await listBookings(boss, { typeId: k.id });
    expect(all.map((b) => [b.name, b.resource_name, b.seats, b.status]).sort()).toEqual([["Ida", "Table 2", 4, "confirmed"], ["Jon", "Table 1", 2, "pending"], ["Kai", "Table 2", 2, "pending"]]);
    // Resource bookings don't make the contact busy on their own calendar.
    expect(all.every((b) => b.staff_id === boss.userId)).toBe(true);
    await expect(bookSlot(t, k.id, guest("Lea", seven.starts_at, { seats: 1 }), BASE)).rejects.toThrow(/no longer open/);
  });

  it("without capacity management, one booking takes the whole resource; archived resources aren't offered", async () => {
    const court = await saveResource(boss, { name: "Court A", capacity: 4 });
    const k = await saveType(boss, { name: "Tennis", slug: "tennis", staffId: boss.userId, durationMinutes: 60, minNoticeHours: 0, maxDaysAhead: 60, bookOn: "resources", resourceIds: [court.id], hours: [{ weekday: 1, start: "08:00", end: "10:00" }] });
    const slots = await publicSlots(t, k.id, monday);
    expect(slots.map((s) => local(s.starts_at))).toEqual(["08:00", "09:00"]);
    await bookSlot(t, k.id, guest("Max", slots[0]!.starts_at), BASE);
    expect((await publicSlots(t, k.id, monday)).map((s) => local(s.starts_at))).toEqual(["09:00"]);
    await setResourceActive(boss, court.id, false);
    expect(await publicSlots(t, k.id, monday)).toEqual([]);
    expect((await listResources(boss, true)).find((r) => r.id === court.id)).toMatchObject({ is_active: false, upcoming: 1 });
    await setResourceActive(boss, court.id, true);
  });
});

describe("schedules", () => {
  it("offers weekly hours only between the kind's dates, and a custom kind only its listed times", async () => {
    const week = await saveType(boss, { name: "Pop-up", slug: "popup", staffId: ana.userId, durationMinutes: 60, minNoticeHours: 0, maxDaysAhead: 90, dateFrom: addDays(monday, 7), hours: [{ weekday: 1, start: "09:00", end: "10:00" }] });
    expect(await publicSlots(t, week.id, monday)).toEqual([]);
    expect((await publicSlots(t, week.id, addDays(monday, 7))).length).toBe(1);
    await expect(saveType(boss, { name: "Talk", slug: "talk", staffId: ana.userId, durationMinutes: 30, schedule: "custom" })).rejects.toThrow(/at least one time/);
    await expect(saveType(boss, { name: "Talk", slug: "talk", staffId: ana.userId, durationMinutes: 30, schedule: "custom", slots: [{ start: `${monday}T10:00`, end: `${monday}T11:00` }, { start: `${monday}T10:30`, end: `${monday}T11:30` }] })).rejects.toThrow(/overlap/);
    const custom = await saveType(boss, {
      name: "Talk", slug: "talk", staffId: ana.userId, durationMinutes: 30, minNoticeHours: 0, maxDaysAhead: 60, schedule: "custom",
      slots: [{ start: `${monday}T15:00`, end: `${monday}T15:45` }, { start: `${addDays(monday, 2)}T11:00`, end: `${addDays(monday, 2)}T12:00` }],
    });
    expect(custom.slots).toEqual([{ starts_at: `${monday}T15:00`, ends_at: `${monday}T15:45` }, { starts_at: `${addDays(monday, 2)}T11:00`, ends_at: `${addDays(monday, 2)}T12:00` }]);
    expect((await publicType(t, "talk"))!.slot_days).toEqual([monday, addDays(monday, 2)]);
    const s = await publicSlots(t, custom.id, monday);
    expect(s.map((x) => [local(x.starts_at), local(x.ends_at)])).toEqual([["15:00", "15:45"]]);
    await bookSlot(t, custom.id, guest("Ned", s[0]!.starts_at), BASE);
    expect(await publicSlots(t, custom.id, monday)).toEqual([]);
  });
});

describe("shared links", () => {
  it("preselects a person even on a kind that assigns automatically, and counts its bookings", async () => {
    const k = await saveType(boss, { name: "Consult", slug: "consult", staffIds: [ana.userId, ben.userId], durationMinutes: 60, minNoticeHours: 0, maxDaysAhead: 60, hours: [{ weekday: 1, start: "13:00", end: "14:00" }] });
    await expect(createShareLink(ana, k.id, ben.userId)).rejects.toBeInstanceOf(ForbiddenError);
    const link = await createShareLink(ana, k.id, ana.userId);
    expect(await resolveLink(t, link.code)).toEqual({ slug: "consult", staffId: ana.userId });
    const s = (await publicSlots(t, k.id, monday, undefined, ana.userId))[0]!;
    await bookSlot(t, k.id, guest("Oli", s.starts_at, { link: link.code }), BASE);
    const [b] = await listBookings(boss, { typeId: k.id });
    expect(b!.staff_id).toBe(ana.userId);
    expect((await listLinks(ana, { mine: true }))[0]).toMatchObject({ code: link.code, bookings: 1, staff_name: "ana" });
    expect(await listLinks(ben, { mine: true })).toEqual([]);
    await expect(deleteShareLink(ben, link.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteShareLink(ana, link.id);
    expect(await resolveLink(t, link.code)).toBeNull();
  });

  it("makes a one-off link from a few chosen times, kept off the board", async () => {
    const base = (await listTypes(boss)).find((x) => x.slug === "consult")!;
    const link = await createOneOffLink(ben, { typeId: base.id, slots: [{ start: `${addDays(monday, 1)}T16:00`, end: `${addDays(monday, 1)}T16:30` }] });
    expect(link).toMatchObject({ one_off: true, staff_id: ben.userId, slots: [{ starts_at: `${addDays(monday, 1)}T16:00`, ends_at: `${addDays(monday, 1)}T16:30` }] });
    expect((await listTypes(boss)).some((x) => x.one_off)).toBe(false);
    expect((await listTypes(boss, { oneOff: true })).map((x) => x.slug)).toEqual([link.slug]);
    expect((await publicTypes(t))!.types.some((x) => x.slug === link.slug)).toBe(false);
    const s = await publicSlots(t, link.type_id, addDays(monday, 1));
    expect(s.map((x) => [local(x.starts_at), x.staff_ids])).toEqual([["16:00", [ben.userId]]]);
    await expect(createOneOffLink(ben, { typeId: base.id, slots: [{ start: "2020-01-01T10:00", end: "2020-01-01T11:00" }] })).rejects.toThrow(/still to come/);
    await deleteShareLink(ben, link.id);
    expect(await publicType(t, link.slug)).toBeNull();
  });
});

describe("guests, staff bookings and the CRM", () => {
  it("emails guests, up to the kind's limit, and only valid addresses", async () => {
    const k = await saveType(boss, { name: "Tour", slug: "tour", staffId: ben.userId, durationMinutes: 60, minNoticeHours: 0, maxDaysAhead: 60, maxGuests: 2, hours: [{ weekday: 1, start: "16:00", end: "18:00" }] });
    const s = (await publicSlots(t, k.id, monday))[0]!;
    await expect(bookSlot(t, k.id, guest("Pia", s.starts_at, { guests: "a@x.test, b@x.test, c@x.test" }), BASE)).rejects.toThrow(/At most 2 guests/);
    await expect(bookSlot(t, k.id, guest("Pia", s.starts_at, { guests: "not-an-address" }), BASE)).rejects.toThrow(/guest's email/);
    await bookSlot(t, k.id, guest("Pia", s.starts_at, { guests: "Q@x.test\nr@x.test" }), BASE);
    expect((await listBookings(boss, { typeId: k.id }))[0]!.guests).toEqual(["q@x.test", "r@x.test"]);
    expect((await mails("q@x.test"))[0]!.subject).toMatch(/^Pia invited you: Tour/);
  });

  it("lets staff book for a customer inside the hours without the notice limit; members only with themselves", async () => {
    const k = await saveType(boss, { name: "Fitting", slug: "fitting", staffIds: [ana.userId, ben.userId], assign: "visitor", durationMinutes: 60, minNoticeHours: 720, maxDaysAhead: 1, hours: [{ weekday: 1, start: "09:00", end: "11:00" }] });
    expect(await publicSlots(t, k.id, monday)).toEqual([]);
    const s = await staffSlots(ana, k.id, monday, { staffId: ana.userId });
    expect(s.map((x) => local(x.starts_at))).toEqual(["09:00", "10:00"]);
    await expect(bookForCustomer(ana, k.id, { ...guest("Ray", s[0]!.starts_at), staffId: ben.userId }, BASE)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(bookForCustomer(viewer, k.id, { ...guest("Ray", s[0]!.starts_at), staffId: viewer.userId }, BASE)).rejects.toThrow();
    const mine = await bookForCustomer(ana, k.id, { ...guest("Ray", s[0]!.starts_at), staffId: ana.userId }, BASE);
    expect(mine.status).toBe("confirmed");
    const byBoss = await bookForCustomer(boss, k.id, { ...guest("Sam", s[1]!.starts_at), staffId: ben.userId }, BASE);
    const rows = await listBookings(boss, { typeId: k.id });
    expect(rows.map((b) => [b.name, b.staff_name, b.booked_by_name]).sort()).toEqual([["Ray", "ana", "ana"], ["Sam", "ben", "boss"]]);
    expect(rows.find((b) => b.id === byBoss.id)!.local_time).toBe("10:00");
    expect((await mails("ray@guest.test"))[0]!.body).toMatch(/book\/cancel\//);
  });

  it("makes a CRM lead from a booking when the kind says so, owned by the person it is with", async () => {
    const k = await saveType(boss, { name: "Demo call", slug: "demo-call", staffId: ben.userId, durationMinutes: 30, minNoticeHours: 0, maxDaysAhead: 60, createLead: true, hours: [{ weekday: 1, start: "12:00", end: "13:00" }] });
    const s = (await publicSlots(t, k.id, monday))[0]!;
    await bookSlot(t, k.id, { ...guest("Uma", s.starts_at), phone: "+8801711000000" }, BASE);
    const lead = await withTenant(t, async (tx) => (await tx.query("SELECT name, email, phone, source, owner_id FROM crm_lead WHERE email = 'uma@guest.test'")).rows[0]);
    expect(lead).toMatchObject({ name: "Demo call: Uma", source: "appointment", phone: "+8801711000000", owner_id: ben.userId });
    const k2 = await saveType(boss, { name: "No lead", slug: "no-lead", staffId: ben.userId, durationMinutes: 30, minNoticeHours: 0, maxDaysAhead: 60, hours: [{ weekday: 1, start: "12:00", end: "13:00" }] });
    await bookSlot(t, k2.id, guest("Vik", (await publicSlots(t, k2.id, monday))[0]!.starts_at), BASE);
    expect((await withTenant(t, (tx) => tx.query("SELECT 1 FROM crm_lead WHERE email = 'vik@guest.test'"))).rowCount).toBe(0);
  });
});

describe("reminders, ratings and reports", () => {
  it("sends one reminder inside the window, and asks for a rating once it is over", async () => {
    const k = await saveType(boss, { name: "Massage", slug: "massage", staffId: ana.userId, durationMinutes: 60, minNoticeHours: 0, maxDaysAhead: 60, reminderHours: 24, askRating: true, maxGuests: 1, hours: [{ weekday: 1, start: "17:00", end: "18:00" }] });
    const s = (await publicSlots(t, k.id, monday))[0]!;
    const b = await bookSlot(t, k.id, guest("Wes", s.starts_at, { guests: "wife@x.test" }), BASE);
    expect(await sendReminders(t)).toBe(0);
    // Move it to start in two hours, booked three days ago.
    await withTenant(t, (tx) => tx.query("UPDATE appt_booking SET starts_at = now() + interval '2 hours', ends_at = now() + interval '3 hours', created_at = now() - interval '3 days' WHERE id = $1", [b.bookingId]));
    expect(await sendReminders(t)).toBe(1);
    expect(await sendReminders(t)).toBe(0);
    expect((await mails("wes@guest.test")).filter((m) => m.subject.startsWith("Reminder:"))).toHaveLength(1);
    expect((await mails("wife@x.test")).filter((m) => m.subject.startsWith("Reminder:"))).toHaveLength(1);
    expect(await sendRatingRequests(t)).toBe(0);
    await withTenant(t, (tx) => tx.query("UPDATE appt_booking SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' WHERE id = $1", [b.bookingId]));
    expect(await sendRatingRequests(t)).toBe(1);
    expect(await sendRatingRequests(t)).toBe(0);
    const mail = (await mails("wes@guest.test")).find((m) => m.subject === "How was your Massage?")!;
    const token = /\/book\/rate\/(\S+)/.exec(mail.body)![1]!;
    expect(await viewRating(token)).toMatchObject({ type_name: "Massage", name: "Wes", rating: null });
    await expect(rateWithToken(token, 6)).rejects.toThrow(/one to five/);
    await rateWithToken(token, 4, "Lovely");
    await expect(rateWithToken(`${t}.wrong`, 5)).rejects.toThrow(/isn't valid/);
    expect(await viewRating(token)).toMatchObject({ rating: 4, rating_note: "Lovely" });
    expect(await ratingSummary(boss)).toEqual([{ type_id: k.id, type_name: "Massage", ratings: 1, average: "4.0", stars: [0, 0, 0, 1, 0] }]);
  });

  it("counts bookings by kind and by resource, with the people coming", async () => {
    const byType = await bookingStats(boss, "type");
    expect(byType.find((r) => r.key === "Dinner")).toMatchObject({ bookings: 3, confirmed: 1, pending: 2, people: 8 });
    const byRes = await bookingStats(boss, "resource");
    expect(byRes.find((r) => r.key === "Table 2")).toMatchObject({ bookings: 2, people: 6 });
    expect(byType.find((r) => r.key === "Tour")).toMatchObject({ people: 3 });
  });
});
