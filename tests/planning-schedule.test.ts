import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee, decideLeave, listLeaveTypes, requestLeave } from "../modules/hr/service";
import { createShifts, createSlot, deleteSlot, listSlots, publishSlots, releaseShift, saveRole, scheduleLoad } from "../modules/planning/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, planner: Ctx, ann: Ctx, bob: Ctx, annEmp: string, bobEmp: string;
// 2027-04-05 is a Monday.
const at = (day: number, h: number) => `2027-04-${String(day).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00Z`;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("plansched");
  await installModules(t, catalogue, ["planning"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "HR Officer", "Planner"].map(id));
  planner = await newUser(t, "pia");
  await setUserRoles(boss, planner.userId, [id("Planner")]);
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  await setUserRoles(boss, ann.userId, [id("Employee"), id("Planning Employee")]);
  await setUserRoles(boss, bob.userId, [id("Employee"), id("Planning Employee")]);
  annEmp = (await createEmployee(boss, { name: "Ann Rahman", userId: ann.userId })).id;
  bobEmp = (await createEmployee(boss, { name: "Bob Karim", userId: bob.userId })).id;
});
afterAll(closePools);

describe("the schedule", () => {
  it("colours shifts by their role", async () => {
    const chef = await saveRole(planner, { name: "Chef", color: 3 });
    expect(chef.color).toBe(3);
    await expect(saveRole(planner, { name: "Odd", color: 40 })).rejects.toThrow();
    await createSlot(planner, { employeeId: bobEmp, roleId: chef.id, startsAt: at(5, 9), endsAt: at(5, 17) });
    expect((await listSlots(planner, { from: "2027-04-05", to: "2027-04-05" }))[0]).toMatchObject({ role_name: "Chef", role_color: 3, conflict: null });
  });

  it("repeats a shift weekly up to a last day, skipping clashes, and removes a repeat and the ones after it", async () => {
    await createSlot(planner, { employeeId: annEmp, startsAt: at(19, 10), endsAt: at(19, 12) });
    const r = await createShifts(planner, { employeeId: annEmp, startsAt: at(5, 9), endsAt: at(5, 17), repeat: { every: 1, unit: "week", until: "2027-05-03" } });
    expect([r.made, r.skipped]).toEqual([4, 1]);
    const series = (await listSlots(planner, { from: "2027-04-01", to: "2027-05-31", employees: ["ann"] })).filter((x) => x.series_id === r.first.series_id);
    expect(series.map((x) => x.starts_at.slice(0, 10))).toEqual(["2027-04-05", "2027-04-12", "2027-04-26", "2027-05-03"]);
    // The first one has to be possible.
    await expect(createShifts(planner, { employeeId: annEmp, startsAt: at(5, 12), endsAt: at(5, 13), repeat: { every: 1, unit: "day", until: "2027-04-07" } })).rejects.toThrow(/already has a shift/);
    await expect(createShifts(planner, { startsAt: at(5, 9), endsAt: at(5, 10), repeat: { every: 1, unit: "day", until: "2027-04-01" } })).rejects.toThrow(/last day/);
    expect(await deleteSlot(planner, series[2]!.id, { following: true })).toBe(2);
    expect((await listSlots(planner, { from: "2027-04-01", to: "2027-05-31" })).filter((x) => x.series_id === r.first.series_id)).toHaveLength(2);
  });

  it("flags shifts that need attention once time off is approved after planning", async () => {
    const unpaid = (await listLeaveTypes(boss)).find((x) => x.name === "Unpaid leave")!.id;
    const leave = await requestLeave(boss, { employeeId: annEmp, typeId: unpaid, dateFrom: "2027-04-12", dateTo: "2027-04-12" });
    await decideLeave(boss, leave.id, "approve");
    const flagged = await listSlots(planner, { from: "2027-04-01", to: "2027-04-30", attention: true });
    expect(flagged.map((x) => [x.starts_at.slice(0, 10), x.conflict])).toEqual([["2027-04-12", "On approved time off"]]);
  });

  it("lets the person give a shift back when allowed, before it starts, and only their own", async () => {
    const mine = await createSlot(planner, { employeeId: bobEmp, startsAt: at(6, 9), endsAt: at(6, 17), allowRelease: true });
    const fixed = await createSlot(planner, { employeeId: bobEmp, startsAt: at(7, 9), endsAt: at(7, 17) });
    await publishSlots(planner, "2027-04-01", "2027-04-30");
    await expect(releaseShift(ann, mine.id)).rejects.toThrow(/isn't your shift/);
    await expect(releaseShift(bob, fixed.id)).rejects.toThrow(/can't be given back/);
    const open = await releaseShift(bob, mine.id);
    expect([open.employee_id, open.user_id]).toEqual([null, null]);
    expect((await listSlots(ann, { from: "2027-04-06", to: "2027-04-06", openOnly: true })).map((x) => x.id)).toEqual([mine.id]);
  });

  it("weighs planned hours against what each person can work", async () => {
    const load = await scheduleLoad(planner, "2027-04-12", "2027-04-18");
    const a = load.find((x) => x.employee_id === annEmp)!;
    // Five working days (Friday and Saturday are the weekend) at 8 hours, less the day of approved time off.
    expect(a).toMatchObject({ hours: "8.00", capacity: "32.00" });
    expect(load.map((x) => x.employee_name)).toEqual(["Ann Rahman", "Bob Karim"]);
    await expect(scheduleLoad(ann, "2027-04-12", "2027-04-18")).rejects.toBeInstanceOf(ForbiddenError);
  });
});
