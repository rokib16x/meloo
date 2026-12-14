import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addClosing, bookSlot, cancelWithToken, confirmBooking, deleteClosing, deleteQuestion, getType, listAnswers, listBookings, listTypes, publicSlots, publicType, saveQuestion, saveType, viewBooking,
} from "../modules/appointments/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let t: string, boss: Ctx, ana: Ctx, ben: Ctx, viewer: Ctx, monday: string;
const BASE = "https://shop.example";

function nextMonday(): string {
  const d = new Date(Date.now() + 8 * 86400_000);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const local = (iso: string) => new Date(Date.parse(iso) + 6 * 3600_000).toISOString().slice(11, 16); // Asia/Dhaka, UTC+6
const guest = (name: string, startsAt: string) => ({ name, email: `${name.toLowerCase()}@guest.test`, startsAt });
const at = async (typeId: string, hhmm: string, staffId?: string) => (await publicSlots(t, typeId, monday, undefined, staffId)).find((s) => local(s.starts_at) === hhmm)!;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("apptstaff");
  await installModules(t, catalogue, ["appointments"]);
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

describe("several staff", () => {
  it("spreads automatic bookings over whoever is free, fewest bookings first", async () => {
    const k = await saveType(boss, { name: "Haircut", slug: "haircut", staffIds: [ana.userId, ben.userId], durationMinutes: 60, minNoticeHours: 0, maxDaysAhead: 60, hours: [{ weekday: 1, start: "09:00", end: "11:00" }] });
    expect(k.staff.map((s) => s.id).sort()).toEqual([ana.userId, ben.userId].sort());
    expect(k.assign).toBe("auto");
    const nine = await at(k.id, "09:00");
    expect(nine.staff_ids).toHaveLength(2);
    await bookSlot(t, k.id, guest("Ida", nine.starts_at), BASE);
    // One of them is still free at nine, so the slot stays open.
    expect((await at(k.id, "09:00")).staff_ids).toHaveLength(1);
    await bookSlot(t, k.id, guest("Jon", nine.starts_at), BASE);
    expect(await at(k.id, "09:00")).toBeUndefined();
    const ten = await at(k.id, "10:00");
    await bookSlot(t, k.id, guest("Kai", ten.starts_at), BASE);
    await bookSlot(t, k.id, guest("Lea", ten.starts_at), BASE);
    const mine = await listBookings(ana, { mine: true });
    expect(mine).toHaveLength(2);
    expect((await listBookings(ben, { mine: true }))).toHaveLength(2);
    expect((await listBookings(boss, { staff: ["ana"] })).every((b) => b.staff_id === ana.userId)).toBe(true);
  });

  it("lets the visitor choose the person when the kind says so, and only offers that person's times", async () => {
    const k = await saveType(boss, { name: "Lesson", slug: "lesson", staffIds: [ana.userId, ben.userId], assign: "visitor", durationMinutes: 60, minNoticeHours: 0, maxDaysAhead: 60, hours: [{ weekday: 1, start: "14:00", end: "16:00" }] });
    const p = (await publicType(t, "lesson"))!;
    expect(p.assign).toBe("visitor");
    expect(p.staff).toHaveLength(2);
    const two = await at(k.id, "14:00", ben.userId);
    expect(two.staff_ids).toEqual([ben.userId]);
    await bookSlot(t, k.id, { ...guest("Max", two.starts_at), staffId: ben.userId }, BASE);
    expect(await at(k.id, "14:00", ben.userId)).toBeUndefined();
    expect((await at(k.id, "14:00", ana.userId)).staff_ids).toEqual([ana.userId]);
    // Asking for Ben again at a time he is taken is refused, even though Ana is free.
    await expect(bookSlot(t, k.id, { ...guest("Ned", two.starts_at), staffId: ben.userId }, BASE)).rejects.toThrow("just taken");
    expect((await listBookings(boss, { customers: ["max"] }))[0]!.staff_id).toBe(ben.userId);
  });

  it("refuses an empty staff list and people who are not users", async () => {
    await expect(saveType(boss, { name: "X", slug: "x", staffIds: [], durationMinutes: 30 })).rejects.toThrow("who takes");
    await expect(saveType(boss, { name: "X", slug: "x", staffIds: ["00000000-0000-4000-8000-000000000000"], durationMinutes: 30 })).rejects.toThrow("isn't available");
    await expect(saveType(viewer, { name: "X", slug: "x", staffIds: [ana.userId], durationMinutes: 30 })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("questions, confirmation and cancelling", () => {
  let k: string;
  it("asks the kind's questions and keeps the answers as asked", async () => {
    k = (await saveType(boss, {
      name: "Consult", slug: "consult", staffIds: [ana.userId], durationMinutes: 30, minNoticeHours: 0, maxDaysAhead: 60, autoConfirm: false, minCancelHours: 48,
      intro: "A first talk about your project.", confirmation: "Bring your floor plan.", hours: [{ weekday: 1, start: "16:00", end: "18:00" }],
    })).id;
    const size = await saveQuestion(boss, { typeId: k, label: "Room size", kind: "select", options: "Small\nLarge", required: true });
    const extras = await saveQuestion(boss, { typeId: k, label: "Extras", kind: "checkbox", options: ["Paint", "Floor"] });
    const tel = await saveQuestion(boss, { typeId: k, label: "Mobile", kind: "phone" });
    await expect(saveQuestion(boss, { typeId: k, label: "Pick", kind: "radio" })).rejects.toThrow("one per line");
    await expect(saveQuestion(viewer, { typeId: k, label: "Q", kind: "char" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await getType(boss, k)).questions.map((q) => q.label)).toEqual(["Room size", "Extras", "Mobile"]);

    const s = await at(k, "16:00");
    await expect(bookSlot(t, k, guest("Oli", s.starts_at), BASE)).rejects.toThrow("Please answer: Room size");
    await expect(bookSlot(t, k, { ...guest("Oli", s.starts_at), answers: { [size.id]: "Huge" } }, BASE)).rejects.toThrow("Choose from the answers");
    await expect(bookSlot(t, k, { ...guest("Oli", s.starts_at), answers: { [size.id]: "Large", [tel.id]: "call me" } }, BASE)).rejects.toThrow("phone");
    const r = await bookSlot(t, k, { ...guest("Oli", s.starts_at), answers: { [size.id]: "Large", [extras.id]: ["Paint", "Floor"], [tel.id]: "+880 1700 000000" } }, BASE);
    expect(r.status).toBe("pending");
    const b = (await listBookings(boss, { customers: ["oli"] }))[0]!;
    expect(b.answers).toEqual([{ question: "Room size", answer: "Large" }, { question: "Extras", answer: "Paint, Floor" }, { question: "Mobile", answer: "+880 1700 000000" }]);
    // A pending booking holds the time.
    expect(await at(k, "16:00")).toBeUndefined();
    expect((await listTypes(boss)).find((x) => x.id === k)).toMatchObject({ to_confirm: 1, upcoming: 1 });

    // Deleting a question keeps the answers already given.
    await deleteQuestion(boss, extras.id);
    expect((await listAnswers(boss, { types: ["consult"] })).map((a) => a.question)).toContain("Extras");

    const v = (await viewBooking(r.token))!;
    expect(v).toMatchObject({ status: "pending", confirmation: "Bring your floor plan.", staff_name: expect.any(String) });
    await expect(confirmBooking(viewer, b.id)).rejects.toBeInstanceOf(ForbiddenError);
    // The person it is with may confirm their own booking; another member may not.
    await expect(confirmBooking(ben, b.id)).rejects.toBeInstanceOf(ForbiddenError);
    await confirmBooking(ana, b.id);
    await expect(confirmBooking(boss, b.id)).rejects.toThrow("already confirmed");
    expect((await viewBooking(r.token))!.status).toBe("confirmed");
  });

  it("stops online cancelling inside the kind's window", async () => {
    // A 48-hour window on a booking about a week ahead still allows cancelling.
    const s = await at(k, "17:00");
    const ok = await bookSlot(t, k, { ...guest("Pam", s.starts_at), answers: { [(await getType(boss, k)).questions[0]!.id]: "Small" } }, BASE);
    expect((await viewBooking(ok.token))!.can_cancel).toBe(true);
    await cancelWithToken(ok.token);
    // With a window longer than the time left, the link no longer cancels.
    const kk = await getType(boss, k);
    await saveType(boss, { id: k, name: kk.name, slug: kk.slug, staffIds: [ana.userId], durationMinutes: 30, minNoticeHours: 0, maxDaysAhead: 60, autoConfirm: false, minCancelHours: 720, hours: kk.hours });
    const s2 = await at(k, "17:00");
    const late = await bookSlot(t, k, { ...guest("Quin", s2.starts_at), answers: { [kk.questions[0]!.id]: "Small" } }, BASE);
    expect((await viewBooking(late.token))!.can_cancel).toBe(false);
    await expect(cancelWithToken(late.token)).rejects.toThrow("too late");
  });

  it("offers nothing on a closing day", async () => {
    const k2 = (await saveType(boss, { name: "Check-up", slug: "checkup", staffIds: [ben.userId], durationMinutes: 30, minNoticeHours: 0, maxDaysAhead: 60, hours: [{ weekday: 1, start: "12:00", end: "13:00" }] })).id;
    expect(await publicSlots(t, k2, monday)).toHaveLength(2);
    const c = await addClosing(boss, { dateFrom: monday, reason: "Eid holiday" });
    expect(await publicSlots(t, k2, monday)).toEqual([]);
    await expect(addClosing(viewer, { dateFrom: monday, reason: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(addClosing(boss, { dateFrom: monday, dateTo: "2000-01-01", reason: "x" })).rejects.toThrow("before the first");
    await deleteClosing(boss, c.id);
    expect(await publicSlots(t, k2, monday)).toHaveLength(2);
  });
});
