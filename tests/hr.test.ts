import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addHoliday, balances, cancelLeave, createAllocation, createEmployee, decideLeave, deleteAllocation, deleteEmployee, getEmployee, getPrivate, getWeekend, listDepartments, listEmployees, listHolidays, listLeave,
  listLeaveTypes, myEmployee, requestLeave, saveDepartment, saveJob, saveLeaveType, savePrivate, setEmployeeState, setWeekend, updateEmployee, whoIsOut,
} from "../modules/hr/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let hr: Ctx, lead: Ctx, ann: Ctx, bob: Ctx, nobody: Ctx;
let annEmp: string, bobEmp: string, leadEmp: string, annual: string, sick: string, unpaid: string;
// 2026-03-02 is a Monday. Friday and Saturday are the weekend by default.
const d = (n: number) => new Date(Date.UTC(2026, 2, 1 + n)).toISOString().slice(0, 10);
const YEAR = new Date().getUTCFullYear();
// The n-th working day (Sunday to Thursday) of next March, so the tests do not depend on which year they run in.
const wd = (n: number) => { const x = new Date(Date.UTC(YEAR + 1, 2, 1)); let k = 0; while (k < n) { x.setUTCDate(x.getUTCDate() + 1); if (![5, 6].includes(x.getUTCDay())) k++; } return x.toISOString().slice(0, 10); };

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("hr");
  await installModules(t, catalogue, ["hr"]);
  hr = await newUser(t, "hana", "Owner");
  const roles = await listRoles(hr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(hr, hr.userId, ["Owner", "HR Officer"].map(id));
  lead = await newUser(t, "lena");
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  nobody = await newUser(t, "nobody");
  await setUserRoles(hr, lead.userId, [id("Team Lead")]);
  await setUserRoles(hr, ann.userId, [id("Employee")]);
  await setUserRoles(hr, bob.userId, [id("Employee")]);
  const types = await listLeaveTypes(hr);
  annual = types.find((x) => x.name === "Annual leave")!.id;
  sick = types.find((x) => x.name === "Sick leave")!.id;
  unpaid = types.find((x) => x.name === "Unpaid leave")!.id;
  const dept = await saveDepartment(hr, { name: "Operations" });
  const job = await saveJob(hr, { name: "Supervisor", departmentId: dept.id });
  leadEmp = (await createEmployee(hr, { name: "Lena Lead", userId: lead.userId, jobId: job.id, departmentId: dept.id, hireDate: "2024-01-01" })).id;
  annEmp = (await createEmployee(hr, { name: "Ann Rahman", userId: ann.userId, departmentId: dept.id, managerId: leadEmp, workEmail: "ann@example.test" })).id;
  bobEmp = (await createEmployee(hr, { name: "Bob Karim", userId: bob.userId, departmentId: dept.id })).id;
});
afterAll(closePools);

describe("employees", () => {
  it("get a number, a private record and appear in the directory for any employee", async () => {
    const e = await getEmployee(ann, annEmp);
    expect(e).toMatchObject({ number: "E-00002", name: "Ann Rahman", department_name: "Operations", manager_name: "Lena Lead", work_email: "ann@example.test" });
    expect((await listEmployees(bob, { q: "rahman" })).total).toBe(1);
    expect((await myEmployee(ann))?.id).toBe(annEmp);
    expect(await myEmployee(nobody).catch(() => "forbidden")).toBe("forbidden");
    await expect(createEmployee(ann, { name: "Sneaky" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createEmployee(hr, { name: "Dup", userId: ann.userId })).rejects.toThrow("already belongs");
    await expect(createEmployee(hr, { name: "" })).rejects.toBeInstanceOf(UserError);
  });

  it("report to a manager without loops, and count reports", async () => {
    await expect(updateEmployee(hr, annEmp, { managerId: annEmp })).rejects.toThrow("own manager");
    await expect(updateEmployee(hr, leadEmp, { managerId: annEmp })).rejects.toThrow("loop");
    expect((await getEmployee(hr, leadEmp)).reports).toBe(1);
    await expect(updateEmployee(ann, annEmp, { name: "Renamed" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("keep private details to the person and HR", async () => {
    await savePrivate(ann, annEmp, { birthday: "1995-05-05", bankAccount: "1234-5678", emergencyName: "Mother" });
    expect(await getPrivate(ann, annEmp)).toMatchObject({ birthday: "1995-05-05", bank_account: "1234-5678" });
    expect(await getPrivate(hr, annEmp)).toMatchObject({ emergency_name: "Mother" });
    expect(await getPrivate(bob, annEmp)).toBeNull();
    await expect(savePrivate(bob, annEmp, { notes: "peek" })).rejects.toThrow();
    expect(await getPrivate(lead, annEmp)).toBeNull(); // even their manager does not see it
  });
});

describe("time off", () => {
  it("counts working days without weekends and holidays", async () => {
    await addHoliday(hr, { day: d(3), name: "Test holiday" }); // Wednesday 4 March
    await expect(addHoliday(hr, { day: d(3), name: "Again" })).rejects.toThrow("already");
    expect((await getWeekend(ann))).toEqual([5, 6]);
    // Mon 2 to Sun 8: Mon, Tue, (Wed holiday), Thu, (Fri, Sat weekend), Sun = 4 working days
    const l = await requestLeave(bob, { typeId: unpaid, dateFrom: d(1), dateTo: d(7), reason: "Family" });
    expect(l).toMatchObject({ days: "4.00", state: "requested", employee_id: bobEmp, number: "TO-00001", approver_id: null });
    await cancelLeave(bob, l.id);
    await expect(requestLeave(bob, { typeId: unpaid, dateFrom: d(5), dateTo: d(6) })).rejects.toThrow("weekends or holidays"); // Friday and Saturday
    await expect(requestLeave(bob, { typeId: unpaid, dateFrom: d(2), dateTo: d(1) })).rejects.toBeInstanceOf(UserError);
    expect((await requestLeave(bob, { typeId: unpaid, dateFrom: d(1), halfDay: true })).days).toBe("0.50");
  });

  it("can follow a different weekend", async () => {
    await setWeekend(hr, [0, 6]); // Sunday and Saturday
    const l = await requestLeave(ann, { typeId: unpaid, dateFrom: d(5), dateTo: d(6) }); // Friday and Saturday: one working day
    expect(l.days).toBe("1.00");
    await cancelLeave(ann, l.id);
    await setWeekend(hr, [5, 6]);
    await expect(setWeekend(ann, [1])).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("is limited by the allocation for leave that needs one", async () => {
    await expect(requestLeave(ann, { typeId: annual, dateFrom: wd(2), dateTo: wd(3) })).rejects.toThrow("only 0.00");
    await createAllocation(hr, { employeeId: annEmp, typeId: annual, days: 3, validFrom: `${YEAR}-01-01`, validTo: `${YEAR + 1}-12-31` });
    await expect(createAllocation(ann, { employeeId: annEmp, typeId: annual, days: 30, validFrom: `${YEAR}-01-01` })).rejects.toBeInstanceOf(ForbiddenError);
    const a = await requestLeave(ann, { typeId: annual, dateFrom: wd(2), dateTo: wd(4) });
    expect(a.state).toBe("requested");
    const b = (await balances(ann, annEmp)).find((x) => x.type_id === annual)!;
    expect(b).toMatchObject({ allocated: "3.00", taken: "0.00", pending: expect.any(String) });
    await expect(requestLeave(ann, { typeId: annual, dateFrom: wd(9), dateTo: wd(11) })).rejects.toThrow("left");
    await cancelLeave(ann, a.id);
  });

  it("goes to the manager, who decides it; nobody decides their own", async () => {
    const req = await requestLeave(ann, { typeId: sick, dateFrom: wd(16), dateTo: wd(17), reason: "Flu" });
    expect(req.approver_id).toBe(lead.userId);
    expect((await listLeave(lead, { toDecide: true })).rows.map((r) => r.number)).toEqual([req.number]);
    expect((await listLeave(bob)).rows.every((r) => r.employee_id === bobEmp)).toBe(true); // a colleague sees only their own
    await expect(decideLeave(bob, req.id, "approve")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decideLeave(lead, req.id, "refuse")).rejects.toThrow("Say why");
    const ok = await decideLeave(lead, req.id, "approve", "Get well soon");
    expect(ok).toMatchObject({ state: "approved", decided_by: lead.userId, decision_note: "Get well soon" });
    await expect(decideLeave(lead, req.id, "approve")).rejects.toThrow("already been decided");
    const own = await requestLeave(lead, { typeId: sick, dateFrom: wd(20) });
    await expect(decideLeave(lead, own.id, "approve")).rejects.toThrow("your own");
    expect((await decideLeave(hr, own.id, "refuse", "Not this week")).state).toBe("refused");
  });

  it("is approved straight away when the kind needs no approval, and HR may ask for someone", async () => {
    const free = await saveLeaveType(hr, { name: "Compensatory", needsApproval: false });
    const l = await requestLeave(bob, { typeId: free.id, dateFrom: wd(23) });
    expect(l.state).toBe("approved");
    await expect(requestLeave(bob, { employeeId: annEmp, typeId: free.id, dateFrom: wd(24) })).rejects.toBeInstanceOf(ForbiddenError);
    const forAnn = await requestLeave(hr, { employeeId: annEmp, typeId: free.id, dateFrom: wd(24) });
    expect(forAnn.employee_id).toBe(annEmp);
    await expect(requestLeave(nobody, { typeId: free.id, dateFrom: wd(25) })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("refuses overlaps, and shows who is out", async () => {
    await expect(requestLeave(bob, { typeId: sick, dateFrom: wd(23) })).rejects.toThrow("overlaps");
    const out = await whoIsOut(hr, wd(23));
    expect(out.map((x) => x.employee_name)).toContain("Bob Karim");
    expect(await whoIsOut(hr, "2000-01-01")).toEqual([]);
  });

  it("can be cancelled by the person while approved and not started, or by HR", async () => {
    const approved = (await listLeave(hr, { states: ["approved"], employeeId: annEmp })).rows[0]!;
    await cancelLeave(ann, approved.id);
    await expect(cancelLeave(ann, approved.id)).rejects.toThrow("already closed");
    const mine = (await listLeave(bob, { states: ["approved"] })).rows[0]!;
    await expect(cancelLeave(ann, mine.id)).rejects.toThrow(); // she cannot even see it
    await cancelLeave(hr, mine.id);
  });
});

describe("allocations and people who leave", () => {
  it("cannot be removed if that would leave more leave taken than allocated", async () => {
    await createAllocation(hr, { employeeId: bobEmp, typeId: annual, days: 2, validFrom: `${YEAR}-01-01`, validTo: `${YEAR + 1}-12-31` });
    const alloc = (await balances(hr, bobEmp)).find((x) => x.type_id === annual)!;
    expect(alloc.allocated).toBe("2.00");
    const l = await requestLeave(bob, { typeId: annual, dateFrom: wd(30), dateTo: wd(31) });
    await decideLeave(hr, l.id, "approve");
    const { listAllocations } = await import("../modules/hr/service");
    const a = (await listAllocations(hr, bobEmp))[0]!;
    await expect(deleteAllocation(hr, a.id)).rejects.toThrow("more leave taken");
  });

  it("a person who leaves keeps their record, loses open requests, and cannot ask again", async () => {
    const pending = await requestLeave(ann, { typeId: sick, dateFrom: wd(40) });
    const left = await setEmployeeState(hr, annEmp, "left", "2026-12-31");
    expect(left).toMatchObject({ state: "left", left_on: "2026-12-31" });
    expect((await listLeave(hr, { employeeId: annEmp, states: ["cancelled"] })).rows.map((r) => r.number)).toContain(pending.number);
    await expect(requestLeave(ann, { typeId: sick, dateFrom: wd(41) })).rejects.toThrow("has left");
    await expect(setEmployeeState(hr, annEmp, "left")).rejects.toBeInstanceOf(UserError);
    await expect(deleteEmployee(hr, annEmp)).rejects.toThrow("Mark them as left");
    await setEmployeeState(hr, annEmp, "active");
    expect((await listHolidays(hr, 2026)).length).toBe(1);
  });
});

describe("the employee profile", () => {
  it("keeps a photo, job title, work mobile and tags, and the personal details HR records", async () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const e = await createEmployee(hr, { name: "Profile Person", jobTitle: "Sales manager", workMobile: "01700-000000", tags: ["Remote", "Driver"], photo: png });
    const got = await getEmployee(hr, e.id);
    expect(got.job_title).toBe("Sales manager");
    expect(got.work_mobile).toBe("01700-000000");
    expect(got.tags).toEqual(["Remote", "Driver"]);
    expect(got.photo).toBe(png);
    await savePrivate(hr, e.id, { legalName: "Profile P. Person", gender: "female", maritalStatus: "married", children: 2, nationality: "Bangladeshi", homeWorkDistance: "7.5", passportNo: "A1234567" } as never);
    const priv = await getPrivate(hr, e.id);
    expect(priv).toMatchObject({ legal_name: "Profile P. Person", gender: "female", marital_status: "married", children: 2, nationality: "Bangladeshi", home_work_distance: "7.5", passport_no: "A1234567" });
    await updateEmployee(hr, e.id, { photo: "" });
    expect((await getEmployee(hr, e.id)).photo).toBeNull();
  });
  it("refuses a photo that is not a picture, and more than ten tags", async () => {
    await expect(createEmployee(hr, { name: "Bad Photo", photo: "https://example.com/x.png" })).rejects.toThrow(UserError);
    await expect(createEmployee(hr, { name: "Many Tags", tags: Array.from({ length: 11 }, (_, i) => `t${i}`) })).rejects.toThrow(UserError);
  });
});

describe("department managers", () => {
  it("a department can have a manager, which can be changed or cleared, and listing shows their name", async () => {
    const boss = await createEmployee(hr, { name: "Dept Boss" });
    const dep = await saveDepartment(hr, { name: "Managed Dept", managerId: boss.id });
    expect((await listDepartments(hr)).find((x) => x.id === dep.id)).toMatchObject({ manager_id: boss.id, manager_name: "Dept Boss" });
    await saveDepartment(hr, { id: dep.id, name: "Managed Dept", managerId: "" });
    expect((await listDepartments(hr)).find((x) => x.id === dep.id)?.manager_id).toBeNull();
  });
});

describe("lists HR keeps and the department tree", () => {
  it("work locations, employee types and departure reasons are kept, used on employees, and a reason is recorded when someone leaves", async () => {
    const { saveWorkLocation, listWorkLocations, employeeTypes, departureReasons } = await import("../modules/hr/service");
    await saveWorkLocation(hr, { name: "Head office", kind: "office", address: "Dhaka" });
    const loc = (await listWorkLocations(hr)).find((x) => x.name === "Head office")!;
    await employeeTypes.save(hr, { name: "Apprentice" });
    const type = (await employeeTypes.list(hr)).find((x) => x.name === "Apprentice")!;
    await departureReasons.save(hr, { name: "Moved abroad" });
    const reason = (await departureReasons.list(hr)).find((x) => x.name === "Moved abroad")!;
    const e = await createEmployee(hr, { name: "Leaver Person", workLocationId: loc.id, typeId: type.id });
    expect(await getEmployee(hr, e.id)).toMatchObject({ work_location_name: "Head office", type_name: "Apprentice" });
    await setEmployeeState(hr, e.id, "left", undefined, { reasonId: reason.id, note: "Family" });
    expect(await getEmployee(hr, e.id)).toMatchObject({ state: "left", departure_reason_name: "Moved abroad", departure_note: "Family" });
    await setEmployeeState(hr, e.id, "active");
    expect((await getEmployee(hr, e.id)).departure_reason_id).toBeNull();
    // Removing a location used by someone just clears it on them.
    const { deleteWorkLocation } = await import("../modules/hr/service");
    await deleteWorkLocation(hr, loc.id);
    expect((await getEmployee(hr, e.id)).work_location_id).toBeNull();
  });
  it("departments nest, show their full name, and refuse a loop", async () => {
    const top = await saveDepartment(hr, { name: "Tree Top" });
    const mid = await saveDepartment(hr, { name: "Tree Mid", parentId: top.id });
    const low = await saveDepartment(hr, { name: "Tree Low", parentId: mid.id });
    expect((await listDepartments(hr)).find((x) => x.id === low.id)?.full_name).toBe("Tree Top / Tree Mid / Tree Low");
    await expect(saveDepartment(hr, { id: top.id, name: "Tree Top", parentId: low.id })).rejects.toThrow("loop");
    await expect(saveDepartment(hr, { id: top.id, name: "Tree Top", parentId: top.id })).rejects.toThrow(UserError);
  });
});
