import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addWorkingHoursTx, getWorkingHours, saveWorkingHours } from "../modules/helpdesk/hours";
import { createTicket, getTicket, saveSla } from "../modules/helpdesk/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, agent: Ctx;
// Asia/Dhaka is UTC+6 all year. 2030-05-06 is a Monday, 2030-05-10 a Friday.
const dhaka = (date: string, hhmm: string) => `${date}T${hhmm}:00+06:00`;
const at = (from: string, hours: string) => withTenant(t, (tx) => addWorkingHoursTx(tx, from, hours));
const local = (iso: string) => new Date(Date.parse(iso) + 6 * 3600_000).toISOString().slice(0, 16).replace("T", " ");

beforeAll(async () => {
  await freshDb();
  t = await newTenant("hours");
  await installModules(t, catalogue, ["helpdesk"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Helpdesk Manager"].map(id));
  agent = await newUser(t, "ann");
  await setUserRoles(boss, agent.userId, [id("Helpdesk Agent")]);
});
afterAll(closePools);

describe("helpdesk working hours", () => {
  it("count round the clock until hours are set", async () => {
    expect(await getWorkingHours(agent)).toEqual({ timezone: "Asia/Dhaka", windows: [] });
    expect(local(await at(dhaka("2030-05-06", "15:00"), "4"))).toBe("2030-05-06 19:00");
  });

  it("are set by managers, with two windows a day at most checked for overlap, and a known time zone", async () => {
    const days = [0, 1, 2, 3, 4]; // Sunday to Thursday
    await saveWorkingHours(boss, { windows: days.map((weekday) => ({ weekday, start: "09:00", end: "17:00" })) });
    expect((await getWorkingHours(agent)).windows).toHaveLength(5);
    await expect(saveWorkingHours(agent, { windows: [] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveWorkingHours(boss, { windows: [{ weekday: 1, start: "09:00", end: "12:00" }, { weekday: 1, start: "11:00", end: "13:00" }] })).rejects.toThrow("overlap");
    await expect(saveWorkingHours(boss, { windows: [{ weekday: 1, start: "12:00", end: "09:00" }] })).rejects.toThrow("end after it starts");
    await expect(saveWorkingHours(boss, { timezone: "Mars/Olympus", windows: [] })).rejects.toBeInstanceOf(UserError);
    await expect(saveWorkingHours(boss, { windows: [{ weekday: 1, start: "9am", end: "5pm" }] })).rejects.toBeInstanceOf(UserError);
    expect((await getWorkingHours(agent)).windows).toHaveLength(5); // nothing changed by the refusals
  });

  it("count only the open hours: a promise carries over to the next working day", async () => {
    // Monday 15:00, 4 hours: 2 left today (15:00 to 17:00), 2 more on Tuesday from 09:00.
    expect(local(await at(dhaka("2030-05-06", "15:00"), "4"))).toBe("2030-05-07 11:00");
    // Inside one day it is just the hours.
    expect(local(await at(dhaka("2030-05-06", "10:00"), "2"))).toBe("2030-05-06 12:00");
    // Before opening, the clock starts at opening.
    expect(local(await at(dhaka("2030-05-06", "07:00"), "1"))).toBe("2030-05-06 10:00");
    // After closing, it starts the next morning.
    expect(local(await at(dhaka("2030-05-06", "18:30"), "1"))).toBe("2030-05-07 10:00");
  });

  it("skip the weekend", async () => {
    // Friday and Saturday are closed: from Friday 10:00, one hour lands on Sunday 10:00.
    expect(local(await at(dhaka("2030-05-10", "10:00"), "1"))).toBe("2030-05-12 10:00");
    // Thursday 16:00 plus 10 hours: 1 hour Thursday, 8 on Sunday, 1 on Monday.
    expect(local(await at(dhaka("2030-05-09", "16:00"), "10"))).toBe("2030-05-13 10:00");
  });

  it("set the promised times of a new ticket", async () => {
    await saveSla(boss, { name: "Answer in 400 working hours", kind: "first_response", targetHours: "400" });
    const tk = await createTicket(agent, { subject: "Printer jams" });
    const detail = await getTicket(agent, tk.id);
    // 400 working hours is 50 eight-hour days, about ten weeks of a five-day week: much later than 400 plain hours (about 17 days).
    expect(Date.parse(detail.first_response_due!) - Date.now()).toBeGreaterThan(30 * 86400_000);
  });
});
