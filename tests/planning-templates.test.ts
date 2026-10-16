import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee, decideLeave, listLeaveTypes, requestLeave } from "../modules/hr/service";
import { applyTemplate, createSlot, deleteTemplate, listRoles as listPlanRoles, listSlots, listTemplates, saveRole, saveTemplate } from "../modules/planning/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, staff: Ctx, ann: string, bob: string, cook: string;
// 2030-05-06 is a Monday.
const week = { from: "2030-05-06", to: "2030-05-12" };

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("plantpl");
  await installModules(t, catalogue, ["planning"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Planner", "HR Officer"].map(id));
  staff = await newUser(t, "stan");
  await setUserRoles(boss, staff.userId, [id("Planning Employee")]);
  ann = (await createEmployee(boss, { name: "Ann Rahman" })).id;
  bob = (await createEmployee(boss, { name: "Bob Karim" })).id;
  cook = (await saveRole(boss, { name: "Cook" })).id;
});
afterAll(closePools);

const shiftsOf = async (employeeId: string | null) => (await listSlots(boss, { from: "2030-05-01", to: "2030-05-31" })).filter((s) => s.employee_id === employeeId);
const hm = (iso: string) => new Date(iso).toISOString().slice(0, 16).replace("T", " ");

describe("shift templates", () => {
  it("are named patterns kept by planners", async () => {
    await saveTemplate(boss, { name: "Morning", roleId: cook, startTime: "08:00", endTime: "16:00", note: "Open the kitchen" });
    await saveTemplate(boss, { name: "Night", startTime: "22:00", endTime: "06:00" });
    expect((await listTemplates(staff)).map((t) => [t.name, t.start_time, t.end_time, t.role_name])).toEqual([["Morning", "08:00", "16:00", "Cook"], ["Night", "22:00", "06:00", null]]);
    await expect(saveTemplate(staff, { name: "Sneaky", startTime: "09:00", endTime: "10:00" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveTemplate(boss, { name: "Morning", startTime: "09:00", endTime: "10:00" })).rejects.toBeInstanceOf(UserError);
    await expect(saveTemplate(boss, { name: "Zero", startTime: "09:00", endTime: "09:00" })).rejects.toThrow("same time");
    await expect(saveTemplate(boss, { name: "Bad", startTime: "25:00", endTime: "10:00" })).rejects.toBeInstanceOf(UserError);
  });

  it("lay the shift over the chosen weekdays, as drafts with the role and note", async () => {
    const [morning] = await listTemplates(boss);
    const r = await applyTemplate(boss, { templateId: morning!.id, employeeId: ann, ...week, weekdays: [1, 2, 3, 4, 5] });
    expect(r).toEqual({ made: 5, skipped: 0 });
    const rows = await shiftsOf(ann);
    expect(rows.map((s) => [hm(s.starts_at), hm(s.ends_at)])).toEqual([["2030-05-06 08:00", "2030-05-06 16:00"], ["2030-05-07 08:00", "2030-05-07 16:00"], ["2030-05-08 08:00", "2030-05-08 16:00"], ["2030-05-09 08:00", "2030-05-09 16:00"], ["2030-05-10 08:00", "2030-05-10 16:00"]]);
    expect(rows.every((s) => s.status === "draft" && s.role_name === "Cook" && s.note === "Open the kitchen")).toBe(true);
  });

  it("finish the next morning for a night template, and skip days where the person already works or is off", async () => {
    const [, night] = await listTemplates(boss);
    await createSlot(boss, { employeeId: bob, startsAt: "2030-05-07T22:00:00Z", endsAt: "2030-05-08T02:00:00Z" }); // clashes with Tuesday night
    const unpaid = (await listLeaveTypes(boss)).find((x) => x.name === "Unpaid leave")!.id;
    const leave = await requestLeave(boss, { employeeId: bob, typeId: unpaid, dateFrom: "2030-05-09", dateTo: "2030-05-09" });
    await decideLeave(boss, leave.id, "approve");
    const r = await applyTemplate(boss, { templateId: night!.id, employeeId: bob, from: "2030-05-06", to: "2030-05-10", weekdays: [1, 2, 3, 4, 5] });
    // Monday and Friday nights go in. Tuesday's clashes with the shift already there, and Wednesday's and Thursday's touch the day of approved time off.
    expect(r).toEqual({ made: 2, skipped: 3 });
    const mon = (await shiftsOf(bob)).find((s) => hm(s.starts_at) === "2030-05-06 22:00")!;
    expect(hm(mon.ends_at)).toBe("2030-05-07 06:00");
  });

  it("make open shifts when nobody is named, and refuse nonsense", async () => {
    const [morning] = await listTemplates(boss);
    expect(await applyTemplate(boss, { templateId: morning!.id, from: "2030-05-13", to: "2030-05-14", weekdays: [1, 2] })).toEqual({ made: 2, skipped: 0 });
    expect((await shiftsOf(null)).length).toBeGreaterThanOrEqual(2);
    await expect(applyTemplate(boss, { templateId: morning!.id, from: "2030-05-14", to: "2030-05-13", weekdays: [1] })).rejects.toThrow("before the first");
    await expect(applyTemplate(boss, { templateId: morning!.id, from: "2030-05-13", to: "2030-05-14", weekdays: [] })).rejects.toBeInstanceOf(UserError);
    await expect(applyTemplate(boss, { templateId: morning!.id, from: "2030-01-01", to: "2031-01-01", weekdays: [1, 2, 3, 4, 5, 6, 0] })).rejects.toThrow("three months");
    await expect(applyTemplate(staff, { templateId: morning!.id, from: "2030-05-13", to: "2030-05-14", weekdays: [1] })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("can be switched off or deleted, and a switched-off one is not applied", async () => {
    const [morning, night] = await listTemplates(boss);
    await saveTemplate(boss, { id: night!.id, name: "Night", startTime: "22:00", endTime: "06:00", isActive: false });
    await expect(applyTemplate(boss, { templateId: night!.id, from: "2030-05-13", to: "2030-05-14", weekdays: [1] })).rejects.toThrow("isn't available");
    await deleteTemplate(boss, morning!.id);
    expect((await listTemplates(boss, true)).map((t) => t.name)).toEqual(["Night"]);
    expect(await listPlanRoles(boss)).toHaveLength(1); // the role stays
  });
});

describe("changing a shift", () => {
  it("keeps its note when only the times change", async () => {
    const { updateSlot } = await import("../modules/planning/service");
    const s = await createSlot(boss, { employeeId: ann, startsAt: "2030-06-03T08:00:00Z", endsAt: "2030-06-03T12:00:00Z", note: "Bring the keys" });
    const moved = await updateSlot(boss, s.id, { startsAt: "2030-06-03T09:00:00Z", endsAt: "2030-06-03T13:00:00Z" });
    expect(moved.note).toBe("Bring the keys");
  });
});
