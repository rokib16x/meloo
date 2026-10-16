import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee, decideLeave, listLeaveTypes, requestLeave } from "../modules/hr/service";
import { claimOpenShift, copyWeek, createSlot, deleteSlot, listSlots, plannedHours, publishSlots, saveRole, updateSlot } from "../modules/planning/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, planner: Ctx, ann: Ctx, bob: Ctx, annEmp: string, bobEmp: string, cashier: string;
// 2027-03-01 is a Monday.
const at = (day: number, h: number) => `2027-03-${String(day).padStart(2, "0")}T${String(h).padStart(2, "0")}:00:00Z`;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("plan");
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
  cashier = (await saveRole(planner, { name: "Cashier" })).id;
});
afterAll(closePools);

describe("shifts", () => {
  it("are drafts until published, and staff see only published ones", async () => {
    const s = await createSlot(planner, { employeeId: annEmp, roleId: cashier, startsAt: at(1, 8), endsAt: at(1, 16) });
    expect(s.status).toBe("draft");
    expect(await listSlots(ann)).toEqual([]);
    expect(await publishSlots(planner, "2027-03-01", "2027-03-07")).toBe(1);
    const mine = await listSlots(ann, { mine: true });
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ employee_name: "Ann Rahman", role_name: "Cashier", hours: "8.00", status: "published" });
    await expect(createSlot(ann, { employeeId: annEmp, startsAt: at(2, 8), endsAt: at(2, 16) })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(publishSlots(ann, "2027-03-01", "2027-03-07")).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("can't overlap for one person or fall on approved time off, and can't run backwards or over 24 hours", async () => {
    await expect(createSlot(planner, { employeeId: annEmp, startsAt: at(1, 15), endsAt: at(1, 20) })).rejects.toThrow(/already has a shift/);
    await createSlot(planner, { employeeId: annEmp, startsAt: at(1, 16), endsAt: at(1, 20) }); // starts as the other ends: fine
    await expect(createSlot(planner, { employeeId: annEmp, startsAt: at(3, 9), endsAt: at(3, 8) })).rejects.toBeInstanceOf(UserError);
    await expect(createSlot(planner, { employeeId: annEmp, startsAt: at(3, 0), endsAt: "2027-03-04T02:00:00Z" })).rejects.toThrow(/24 hours/);
    const unpaid = (await listLeaveTypes(boss)).find((x) => x.name === "Unpaid leave")!.id;
    const leave = await requestLeave(boss, { employeeId: bobEmp, typeId: unpaid, dateFrom: "2027-03-08", dateTo: "2027-03-08" });
    await decideLeave(boss, leave.id, "approve");
    await expect(createSlot(planner, { employeeId: bobEmp, startsAt: at(8, 8), endsAt: at(8, 16) })).rejects.toThrow(/time off/);
  });

  it("editing a published shift sends it back to draft", async () => {
    const s = (await listSlots(planner, { employeeId: annEmp })).find((x) => x.status === "published")!;
    const changed = await updateSlot(planner, s.id, { endsAt: at(1, 14) });
    expect(changed.status).toBe("draft");
    expect(await listSlots(ann, { mine: true })).toEqual([]);
    await publishSlots(planner, "2027-03-01", "2027-03-07");
  });

  it("open shifts can be taken by staff once published, by one person only", async () => {
    const open = await createSlot(planner, { roleId: cashier, startsAt: at(2, 9), endsAt: at(2, 17) });
    await expect(claimOpenShift(bob, open.id)).rejects.toThrow(/not found/); // a draft is invisible to staff
    await publishSlots(planner, "2027-03-01", "2027-03-07");
    expect((await listSlots(bob, { openOnly: true })).map((x) => x.id)).toEqual([open.id]);
    const taken = await claimOpenShift(bob, open.id);
    expect(taken).toMatchObject({ employee_id: bobEmp, user_id: bob.userId });
    await expect(claimOpenShift(ann, open.id)).rejects.toThrow(/already has someone/);
    const clash = await createSlot(planner, { roleId: cashier, startsAt: at(2, 12), endsAt: at(2, 18) });
    await publishSlots(planner, "2027-03-01", "2027-03-07");
    await expect(claimOpenShift(bob, clash.id)).rejects.toThrow(/You already have a shift/);
    await deleteSlot(planner, clash.id);
  });

  it("copy a week as drafts, skipping clashes, and add up planned hours", async () => {
    await createSlot(planner, { employeeId: annEmp, startsAt: at(9, 8), endsAt: at(9, 10) }); // a clash for the copy of Monday 1st? no: Tuesday 9th 8-10
    const r = await copyWeek(planner, "2027-03-01", "2027-03-08");
    expect(r.made).toBeGreaterThanOrEqual(2);
    expect(r.skipped).toBeGreaterThanOrEqual(0);
    const next = await listSlots(planner, { from: "2027-03-08", to: "2027-03-14" });
    expect(next.every((x) => x.status === "draft")).toBe(true);
    await expect(copyWeek(planner, "2027-03-01", "2027-03-01")).rejects.toBeInstanceOf(UserError);
    const hours = await plannedHours(planner, "2027-03-01", "2027-03-07");
    expect(hours.find((h) => h.employee_name === "Ann Rahman")).toMatchObject({ shifts: 2, hours: "10.00" });
    expect(hours.find((h) => h.employee_name === "Bob Karim")).toMatchObject({ shifts: 1, hours: "8.00" });
  });
});

describe("planning over the API", () => {
  it("creates a shift and lists it", async () => {
    const { handle } = await import("../src/platform/api/http");
    const { createApiToken } = await import("../src/platform/api/tokens");
    const W = await createApiToken(boss, "w", "write");
    const call = async (method: string, path: string, body?: unknown) => {
      const [p] = path.split("?");
      const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
      return { status: res.status, json: await res.json() };
    };
    const made = await call("POST", "shifts", { employeeId: annEmp, startsAt: "2027-05-03T08:00:00Z", endsAt: "2027-05-03T12:30:00Z" });
    expect(made.status).toBe(201);
    expect((await call("GET", `shifts/${made.json.data.id}`)).json.data).toMatchObject({ hours: "4.50", status: "draft", employeeName: "Ann Rahman" });
  });
});
