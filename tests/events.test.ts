import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cancelRegistration, checkIn, createEvent, deleteEvent, getEvent, listEvents, listRegistrations, publicPath, registerForEvent, setRegistrationOpen, updateEvent, viewPublicEvent } from "../modules/events/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, org: Ctx, nobody: Ctx;
beforeAll(async () => {
  await freshDb();
  t = await newTenant("events");
  await installModules(t, catalogue, ["events"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Events Manager"].map(id));
  org = await newUser(t, "olga");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, org.userId, [id("Events Organiser")]);
});
afterAll(closePools);

describe("an event", () => {
  let id: string, link: string;
  it("opens for registration through a public link and respects its capacity", async () => {
    const e = await createEvent(org, { name: "Open day", startsAt: "2030-06-01T09:00:00Z", endsAt: "2030-06-01T17:00:00Z", location: "Head office", capacity: 2 });
    id = e.id;
    link = publicPath(t, e.public_token).replace("/e/", "");
    expect(await viewPublicEvent(link)).toBeNull();
    await expect(registerForEvent(link, { name: "Ann", email: "ann@example.test" })).rejects.toThrow(/closed/);
    await setRegistrationOpen(org, id, true);
    expect(await viewPublicEvent(link)).toMatchObject({ name: "Open day", spotsLeft: 2 });
    const a = await registerForEvent(link, { name: "Ann", email: "Ann@Example.test" });
    expect(a.ticket).toMatch(/^[0-9A-F]{10}$/);
    await registerForEvent(link, { name: "Bob", email: "bob@example.test" });
    await expect(registerForEvent(link, { name: "Cy", email: "cy@example.test" })).rejects.toThrow(/full/);
    await expect(registerForEvent(link, { name: "Ann again", email: "ann@example.test" })).rejects.toThrow(/already registered|full/);
    expect((await viewPublicEvent(link))!.spotsLeft).toBe(0);
    const mail = await withTenant(t, async (tx) => (await tx.query("SELECT to_email, body FROM outbox WHERE subject LIKE 'You are registered%' ORDER BY to_email")).rows);
    expect(mail.map((m) => m.to_email)).toEqual(["ann@example.test", "bob@example.test"]);
    expect(mail[0].body).toContain(a.ticket);
  });

  it("checks people in by ticket once, and frees a place when a registration is cancelled", async () => {
    const regs = await listRegistrations(org, id);
    const ann = regs.find((r) => r.name === "Ann")!;
    const bob = regs.find((r) => r.name === "Bob")!;
    expect((await checkIn(org, id, ann.ticket_code.toLowerCase())).status).toBe("attended");
    await expect(checkIn(org, id, ann.ticket_code)).rejects.toThrow(/already checked in/);
    await expect(checkIn(org, id, "NOPE")).rejects.toThrow(/No ticket/);
    await expect(cancelRegistration(org, ann.id)).rejects.toThrow(/already attended/);
    await cancelRegistration(org, bob.id);
    await expect(checkIn(org, id, bob.ticket_code)).rejects.toThrow(/cancelled/);
    expect((await viewPublicEvent(link))!.spotsLeft).toBe(1);
    await registerForEvent(link, { name: "Bob", email: "bob@example.test" }); // a cancelled address may register again
    expect(await getEvent(org, id)).toMatchObject({ registered: 2, attended: 1 });
  });

  it("refuses a capacity below the people registered, bad input, wrong links and outsiders", async () => {
    await expect(updateEvent(org, id, { name: "Open day", startsAt: "2030-06-01T09:00:00Z", endsAt: "2030-06-01T17:00:00Z", capacity: 1 })).rejects.toThrow(/already registered/);
    await expect(createEvent(org, { name: "Backwards", startsAt: "2030-06-02T12:00:00Z", endsAt: "2030-06-02T10:00:00Z" })).rejects.toThrow(/can't end before/);
    await expect(registerForEvent(link, { name: "", email: "x@example.test" })).rejects.toThrow(/name/);
    await expect(registerForEvent(link, { name: "Dee", email: "nonsense" })).rejects.toThrow(/valid email/);
    expect(await viewPublicEvent("nonsense")).toBeNull();
    await expect(registerForEvent(`${t}.wrong`, { name: "Dee", email: "dee@example.test" })).rejects.toThrow(/closed/);
    await expect(listEvents(nobody)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteEvent(org, id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteEvent(boss, id);
    expect(await listEvents(boss)).toEqual([]);
  });
});
