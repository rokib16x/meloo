import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  balances, createAllocation, createEmployee, decideLeave, leaveCalendar, listEmployees, listLeave, listMandatoryDays, requestLeave, saveDepartment, saveLeaveType, saveMandatoryDay, deleteMandatoryDay,
} from "../modules/hr/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { UserError } from "../src/platform/errors";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let hr: Ctx, lead: Ctx, ann: Ctx, bob: Ctx;
let annEmp: string, kitchen: string;
const YEAR = new Date().getUTCFullYear() + 1;
// The n-th working day (Sunday to Thursday) of next June, so the tests don't depend on today.
const wd = (n: number) => { const x = new Date(Date.UTC(YEAR, 5, 1)); let k = 0; while (k < n) { x.setUTCDate(x.getUTCDate() + 1); if (![5, 6].includes(x.getUTCDay())) k++; } return x.toISOString().slice(0, 10); };
// A Friday in next June (a weekend day by default).
const friday = (() => { const x = new Date(Date.UTC(YEAR, 5, 1)); while (x.getUTCDay() !== 5) x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); })();

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("hrrules");
  await installModules(t, catalogue, ["hr"]);
  hr = await newUser(t, "hana", "Owner");
  const roles = await listRoles(hr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(hr, hr.userId, ["Owner", "HR Officer"].map(id));
  lead = await newUser(t, "lena");
  ann = await newUser(t, "ann");
  await setUserRoles(hr, lead.userId, [id("Team Lead")]);
  await setUserRoles(hr, ann.userId, [id("Employee")]);
  bob = await newUser(t, "bob");
  await setUserRoles(hr, bob.userId, [id("Employee")]);
  kitchen = (await saveDepartment(hr, { name: "Kitchen" })).id;
  const leadEmp = (await createEmployee(hr, { name: "Lena Lead", userId: lead.userId })).id;
  annEmp = (await createEmployee(hr, { name: "Ann Rahman", userId: ann.userId, managerId: leadEmp, departmentId: kitchen })).id;
  await createEmployee(hr, { name: "Bob Karim", userId: bob.userId });
});
afterAll(closePools);

describe("time off rules", () => {
  it("takes two steps when the approver and then HR must say yes", async () => {
    const both = await saveLeaveType(hr, { name: "Study leave", approval: "both" });
    const l = await requestLeave(ann, { typeId: both.id, dateFrom: wd(1) });
    expect((await listLeave(lead, { toDecide: true })).rows.map((r) => r.id)).toContain(l.id);
    const first = await decideLeave(lead, l.id, "approve");
    expect(first.state).toBe("second");
    expect(first.first_approved_by).toBe(lead.userId);
    // The approver is done; it now waits for HR.
    expect((await listLeave(lead, { toDecide: true })).rows.map((r) => r.id)).not.toContain(l.id);
    await expect(decideLeave(lead, l.id, "approve")).rejects.toThrow("HR decides this request.");
    expect((await listLeave(hr, { toDecide: true })).rows.map((r) => r.id)).toContain(l.id);
    expect((await decideLeave(hr, l.id, "approve")).state).toBe("approved");
  });

  it("lets only HR decide a kind of leave that HR approves", async () => {
    const hrOnly = await saveLeaveType(hr, { name: "Special leave", approval: "hr" });
    const l = await requestLeave(ann, { typeId: hrOnly.id, dateFrom: wd(3) });
    expect(l.approver_id).toBeNull();
    expect((await listLeave(lead, { toDecide: true })).rows.map((r) => r.id)).not.toContain(l.id);
    expect((await decideLeave(hr, l.id, "approve")).state).toBe("approved");
  });

  it("approves straight away when nobody needs to", async () => {
    const free = await saveLeaveType(hr, { name: "Volunteering", approval: "none" });
    expect(free.needs_approval).toBe(false);
    expect((await requestLeave(ann, { typeId: free.id, dateFrom: wd(5), halfDay: true, halfDayPeriod: "pm" })).state).toBe("approved");
    const l = (await listLeave(ann, { mine: true, typeIds: [free.id] })).rows[0]!;
    expect([l.days, l.half_day_period]).toEqual(["0.50", "pm"]);
  });

  it("counts calendar days when the kind of leave says so", async () => {
    const cal = await saveLeaveType(hr, { name: "Maternity", approval: "none", countCalendarDays: true });
    expect((await requestLeave(ann, { typeId: cal.id, dateFrom: friday })).days).toBe("1.00");
  });

  it("lets a balance go below zero only as far as allowed", async () => {
    const neg = await saveLeaveType(hr, { name: "Training", needsAllocation: true, allowNegative: true, maxNegative: "1", approval: "none" });
    await createAllocation(hr, { employeeId: annEmp, typeId: neg.id, days: 1, validFrom: `${YEAR - 2}-01-01` });
    await requestLeave(ann, { typeId: neg.id, dateFrom: wd(10), dateTo: wd(11) });
    expect((await balances(ann, annEmp)).find((b) => b.type_id === neg.id)!.remaining).toBe("-1.00");
    await expect(requestLeave(ann, { typeId: neg.id, dateFrom: wd(14) })).rejects.toBeInstanceOf(UserError);
  });

  it("refuses time off on a mandatory day, for the department it covers", async () => {
    const type = await saveLeaveType(hr, { name: "Holiday trip", approval: "manager" });
    await saveMandatoryDay(hr, { name: "Stock count", dateFrom: wd(20), departmentId: kitchen });
    await expect(requestLeave(ann, { typeId: type.id, dateFrom: wd(19), dateTo: wd(21) })).rejects.toThrow("mandatory day");
    // Lena is not in the kitchen, so the day does not bind her.
    expect((await requestLeave(lead, { typeId: type.id, dateFrom: wd(20) })).state).toBe("requested");
    // HR may still enter it.
    expect((await requestLeave(hr, { employeeId: annEmp, typeId: type.id, dateFrom: wd(20) })).state).toBe("requested");
    const days = await listMandatoryDays(ann, YEAR);
    expect(days.map((d) => [d.name, d.department_name])).toEqual([["Stock count", "Kitchen"]]);
    await expect(saveMandatoryDay(ann, { name: "Mine", dateFrom: wd(30) })).rejects.toThrow();
    await deleteMandatoryDay(hr, days[0]!.id);
  });

  it("finds requests that are missing a supporting document", async () => {
    const sick = await saveLeaveType(hr, { name: "Certified sick leave", approval: "manager", needsDocument: true });
    const l = await requestLeave(ann, { typeId: sick.id, dateFrom: wd(40) });
    const rows = (await listLeave(hr, { missingDocument: true })).rows;
    expect(rows.map((r) => r.id)).toContain(l.id);
    expect(rows.find((r) => r.id === l.id)!.has_document).toBe(false);
  });

  it("filters by my team, by type name and by employee name", async () => {
    expect((await listLeave(lead, { team: true })).rows.every((r) => r.employee_name === "Ann Rahman")).toBe(true);
    expect((await listLeave(hr, { types: ["study"] })).rows.map((r) => r.type_name)).toEqual(["Study leave"]);
    expect((await listLeave(hr, { employees: ["lena"] })).rows.every((r) => r.employee_name === "Lena Lead")).toBe(true);
  });

  it("shows colleagues that someone is off, but not which kind of leave", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const sick = await saveLeaveType(hr, { name: "Sick leave (private)", approval: "none", countCalendarDays: true, color: 4 });
    await requestLeave(hr, { typeId: sick.id, dateFrom: today, employeeId: annEmp });
    const bobSees = (await leaveCalendar(bob, today, today)).find((x) => x.employee_name === "Ann Rahman")!;
    expect(bobSees).toMatchObject({ id: null, type_name: null, color: null, state: "approved" });
    expect((await leaveCalendar(hr, today, today)).find((x) => x.employee_name === "Ann Rahman")!.type_name).toBe("Sick leave (private)");
    expect((await leaveCalendar(ann, today, today)).find((x) => x.employee_name === "Ann Rahman")!.type_name).toBe("Sick leave (private)");
    const inDir = (await listEmployees(bob, { names: ["Ann"] })).rows[0]!;
    expect([inDir.presence, inDir.leave_type_name]).toEqual(["leave", null]);
    expect((await listEmployees(hr, { names: ["Ann"] })).rows[0]!.leave_type_name).toBe("Sick leave (private)");
  });
});
