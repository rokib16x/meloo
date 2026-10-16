import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { busyPeople, createEvent, deleteEvent, getEvent, listColleagues, listEvents, respond, updateEvent } from "../modules/calendar/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, ann: Ctx, bob: Ctx, carl: Ctx, mgr: Ctx, nobody: Ctx;
const at = (d: string, h: number) => `${d}T${String(h).padStart(2, "0")}:00:00Z`;

beforeAll(async () => {
  await freshDb();
  t = await newTenant("cal");
  await installModules(t, catalogue, ["calendar"]);
  mgr = await newUser(t, "mgr", "Owner");
  const roles = await listRoles(mgr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(mgr, mgr.userId, ["Owner", "Calendar Manager"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  carl = await newUser(t, "carl");
  nobody = await newUser(t, "nobody");
  for (const u of [ann, bob, carl]) await setUserRoles(mgr, u.userId, [id("Calendar Member")]);
});
afterAll(closePools);

describe("meetings", () => {
  let shared: string;
  it("are made by a member, who is on the list as accepted, and invite others by email", async () => {
    const e = await createEvent(ann, { title: "Kitchen review", startsAt: at("2030-05-06", 10), endsAt: at("2030-05-06", 11), location: "Back office", attendeeIds: [bob.userId] });
    shared = e.id;
    const v = await getEvent(ann, shared);
    expect(v.attendees.map((a) => [a.user_id === ann.userId ? "ann" : "bob", a.status]).sort()).toEqual([["ann", "accepted"], ["bob", "invited"]]);
    const mail = await withTenant(t, async (tx) => (await tx.query("SELECT subject, body FROM outbox WHERE subject LIKE 'Invitation:%'")).rows);
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ subject: "Invitation: Kitchen review" });
    expect(mail[0].body).toContain("Back office");
  });

  it("are seen by everyone with the app when shared, and answered only by the people invited", async () => {
    expect((await listEvents(carl, {})).map((e) => e.title)).toContain("Kitchen review");
    expect((await listEvents(carl, { mine: true })).map((e) => e.title)).not.toContain("Kitchen review");
    expect((await listEvents(bob, { mine: true })).map((e) => e.title)).toContain("Kitchen review");
    await expect(respond(carl, shared, "accepted")).rejects.toThrow(/not invited/);
    await respond(bob, shared, "declined");
    expect((await getEvent(ann, shared)).attendees.find((a) => a.user_id === bob.userId)!.status).toBe("declined");
    expect((await listEvents(bob, { mine: true })).map((e) => e.title)).not.toContain("Kitchen review");
    await respond(bob, shared, "accepted");
  });

  it("stay private to the organiser and the people invited, and open to managers", async () => {
    const p = await createEvent(ann, { title: "Salary talk", startsAt: at("2030-05-07", 9), endsAt: at("2030-05-07", 10), visibility: "private", attendeeIds: [bob.userId] });
    expect((await listEvents(bob, {})).map((e) => e.title)).toContain("Salary talk");
    expect((await listEvents(carl, {})).map((e) => e.title)).not.toContain("Salary talk");
    await expect(getEvent(carl, p.id)).rejects.toThrow(/isn't available/);
    expect((await listEvents(mgr, {})).map((e) => e.title)).toContain("Salary talk");
  });

  it("are changed or removed only by their organiser or a manager", async () => {
    await expect(updateEvent(bob, shared, { title: "Mine now" })).rejects.toThrow();
    await expect(deleteEvent(bob, shared)).rejects.toThrow();
    const up = await updateEvent(ann, shared, { title: "Kitchen review (moved)", attendeeIds: [bob.userId, carl.userId] });
    expect(up.title).toBe("Kitchen review (moved)");
    expect((await getEvent(ann, shared)).attendees).toHaveLength(3);
    expect(await withTenant(t, async (tx) => (await tx.query("SELECT 1 FROM outbox WHERE subject LIKE 'Invitation:%'")).rowCount)).toBe(3); // bob twice (two meetings), carl once; bob, already invited, is not mailed again
    await updateEvent(mgr, shared, { location: "Main hall" });
  });

  it("limit the list to a period and report who is busy without saying with what", async () => {
    expect((await listEvents(ann, { from: at("2030-05-06", 0), to: at("2030-05-07", 0) })).map((e) => e.title)).toEqual(["Kitchen review (moved)"]);
    expect(await listEvents(ann, { from: at("2031-01-01", 0), to: at("2031-02-01", 0) })).toEqual([]);
    expect(await busyPeople(ann, [bob.userId, carl.userId], at("2030-05-06", 10), at("2030-05-06", 12))).toEqual([expect.objectContaining({ name: expect.any(String) }), expect.objectContaining({ name: expect.any(String) })]);
    expect(await busyPeople(ann, [bob.userId], at("2030-05-06", 12), at("2030-05-06", 13))).toEqual([]);
    expect((await listColleagues(ann)).length).toBeGreaterThanOrEqual(4);
  });

  it("refuse a meeting that ends before it starts, a missing title, and people without the app", async () => {
    await expect(createEvent(ann, { title: "Backwards", startsAt: at("2030-05-08", 12), endsAt: at("2030-05-08", 11) })).rejects.toThrow(/can't end before/);
    await expect(createEvent(ann, { title: "  ", startsAt: at("2030-05-08", 10), endsAt: at("2030-05-08", 11) })).rejects.toThrow(/title/);
    await expect(createEvent(nobody, { title: "x", startsAt: at("2030-05-08", 10), endsAt: at("2030-05-08", 11) })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listEvents(nobody, {})).rejects.toBeInstanceOf(ForbiddenError);
  });
});
