import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEvent, deleteEvent, listEvents, updateEvent } from "../modules/calendar/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, ann: Ctx, bob: Ctx;
const at = (d: string, h: number) => `${d}T${String(h).padStart(2, "0")}:00:00Z`;
const all = (c: Ctx, title: string) => listEvents(c, { from: "2029-01-01T00:00:00Z", to: "2032-01-01T00:00:00Z" }).then((r) => r.filter((e) => e.title === title));
const days = (rows: { starts_at: string }[]) => rows.map((e) => e.starts_at.slice(0, 10));

beforeAll(async () => {
  await freshDb();
  t = await newTenant("calrep");
  await installModules(t, catalogue, ["calendar"]);
  const boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Calendar Manager"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  for (const u of [ann, bob]) await setUserRoles(boss, u.userId, [id("Calendar Member")]);
});
afterAll(closePools);

describe("repeating meetings", () => {
  it("make one real meeting for each repeat, sharing a series, and invite people once", async () => {
    await createEvent(ann, { title: "Monday stand-up", startsAt: at("2030-05-06", 9), endsAt: at("2030-05-06", 10), attendeeIds: [bob.userId], repeat: { every: "weekly", count: 4 } });
    const rows = await all(ann, "Monday stand-up");
    expect(days(rows)).toEqual(["2030-05-06", "2030-05-13", "2030-05-20", "2030-05-27"]);
    expect(new Set(rows.map((r) => r.series_id)).size).toBe(1);
    expect(rows.every((r) => r.repeat === "weekly" && r.ends_at.slice(11, 13) === "10" && r.attendees.length === 2)).toBe(true);
    const mail = await withTenant(t, async (tx) => (await tx.query("SELECT body FROM outbox WHERE subject = 'Invitation: Monday stand-up'")).rows);
    expect(mail).toHaveLength(1);
    expect(mail[0].body).toContain("repeats weekly (4 meetings)");
  });

  it("stop on the last day, and handle daily, every other week and monthly steps", async () => {
    await createEvent(ann, { title: "Daily huddle", startsAt: at("2030-06-03", 8), endsAt: at("2030-06-03", 9), repeat: { every: "daily", until: "2030-06-07" } });
    expect(days(await all(ann, "Daily huddle"))).toEqual(["2030-06-03", "2030-06-04", "2030-06-05", "2030-06-06", "2030-06-07"]);
    await createEvent(ann, { title: "Payroll check", startsAt: at("2030-06-03", 8), endsAt: at("2030-06-03", 9), repeat: { every: "biweekly", count: 3 } });
    expect(days(await all(ann, "Payroll check"))).toEqual(["2030-06-03", "2030-06-17", "2030-07-01"]);
    await createEvent(ann, { title: "Month end", startsAt: at("2030-01-31", 15), endsAt: at("2030-01-31", 16), repeat: { every: "monthly", count: 3 } });
    expect(days(await all(ann, "Month end"))).toEqual(["2030-01-31", "2030-02-28", "2030-03-31"]);
  });

  it("need an end, at least two meetings, and no more than sixty", async () => {
    const base = { title: "Bad", startsAt: at("2030-07-01", 9), endsAt: at("2030-07-01", 10) };
    await expect(createEvent(ann, { ...base, repeat: { every: "weekly" } })).rejects.toThrow("when the repeating ends");
    await expect(createEvent(ann, { ...base, repeat: { every: "weekly", count: 1 } })).rejects.toBeInstanceOf(UserError);
    await expect(createEvent(ann, { ...base, repeat: { every: "weekly", count: 61 } })).rejects.toBeInstanceOf(UserError);
    await expect(createEvent(ann, { ...base, repeat: { every: "weekly", until: "2030-07-01" } })).rejects.toThrow("only one meeting");
    await expect(createEvent(ann, { ...base, repeat: { every: "yearly" as "daily", count: 3 } })).rejects.toBeInstanceOf(UserError);
    expect(await all(ann, "Bad")).toHaveLength(0);
  });

  it("change just one meeting, or this one and all the following, moving later ones by the same amount", async () => {
    const rows = await all(ann, "Monday stand-up");
    await updateEvent(ann, rows[1]!.id, { title: "Stand-up (moved room)", location: "Room 2" });
    expect((await all(ann, "Stand-up (moved room)")).map((e) => e.starts_at.slice(0, 10))).toEqual(["2030-05-13"]);
    // Move the third and fourth from 9:00 to 11:00.
    await updateEvent(ann, rows[2]!.id, { startsAt: at("2030-05-20", 11), endsAt: at("2030-05-20", 12), description: "Bring the rota" }, "following");
    const later = (await all(ann, "Monday stand-up")).map((e) => [e.starts_at.slice(0, 16), e.ends_at.slice(11, 16), e.description]);
    expect(later).toEqual([["2030-05-06 09:00", "10:00", null], ["2030-05-20 11:00", "12:00", "Bring the rota"], ["2030-05-27 11:00", "12:00", "Bring the rota"]]);
  });

  it("remove one meeting, or this one and the following; others cannot touch them", async () => {
    await expect(deleteEvent(bob, (await all(ann, "Month end"))[1]!.id)).rejects.toBeDefined();
    const rows = await all(ann, "Daily huddle");
    expect(await deleteEvent(ann, rows[1]!.id)).toBe(1);
    expect(days(await all(ann, "Daily huddle"))).toEqual(["2030-06-03", "2030-06-05", "2030-06-06", "2030-06-07"]);
    expect(await deleteEvent(ann, rows[2]!.id, "following")).toBe(3);
    expect(days(await all(ann, "Daily huddle"))).toEqual(["2030-06-03"]);
  });
});

describe("reminders", () => {
  it("mail the people who have not declined, once, when the meeting comes within its reminder time", async () => {
    const { sendDueReminders } = await import("../modules/calendar/service");
    const soon = new Date(Date.now() + 40 * 60_000).toISOString();
    const later = new Date(Date.now() + 5 * 3600_000).toISOString();
    const end = (iso: string) => new Date(Date.parse(iso) + 3600_000).toISOString();
    const a = await createEvent(ann, { title: "Supplier call", startsAt: soon, endsAt: end(soon), attendeeIds: [bob.userId], reminderMinutes: 60 });
    await createEvent(ann, { title: "Quarterly review", startsAt: later, endsAt: end(later), attendeeIds: [bob.userId], reminderMinutes: 60 }); // not yet within an hour
    await createEvent(ann, { title: "No reminder asked", startsAt: soon, endsAt: end(soon), attendeeIds: [bob.userId] });
    const { respond } = await import("../modules/calendar/service");
    await respond(bob, a.id, "declined");
    expect(await sendDueReminders(t)).toBe(1);
    const mail = await withTenant(t, async (tx) => (await tx.query("SELECT to_email FROM outbox WHERE subject = 'Reminder: Supplier call'")).rows.map((r) => r.to_email));
    expect(mail).toHaveLength(1); // ann only: bob declined
    expect(await sendDueReminders(t)).toBe(0); // once
    // Moving the meeting earns it a new reminder.
    const moved = new Date(Date.now() + 50 * 60_000).toISOString();
    await updateEvent(ann, a.id, { startsAt: moved, endsAt: end(moved) });
    expect(await sendDueReminders(t)).toBe(1);
  });

  it("refuse a silly reminder time", async () => {
    const s = at("2030-09-02", 9);
    await expect(createEvent(ann, { title: "x", startsAt: s, endsAt: at("2030-09-02", 10), reminderMinutes: 1 })).rejects.toBeInstanceOf(UserError);
    await expect(createEvent(ann, { title: "x", startsAt: s, endsAt: at("2030-09-02", 10), reminderMinutes: 20000 })).rejects.toBeInstanceOf(UserError);
  });
});

describe("changing a meeting", () => {
  it("keeps its location and description when only the title changes", async () => {
    const e = await createEvent(ann, { title: "Planning", startsAt: at("2030-10-01", 9), endsAt: at("2030-10-01", 10), location: "Room 5", description: "Agenda attached" });
    const after = await updateEvent(ann, e.id, { title: "Planning (renamed)" });
    expect(after).toMatchObject({ title: "Planning (renamed)", location: "Room 5", description: "Agenda attached" });
  });
});
