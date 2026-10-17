import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addAttendance } from "../modules/hr/attendance";
import { attendanceReport, headcountReport, leaveReport } from "../modules/hr/reports";
import { createEmployee, decideLeave, requestLeave, saveDepartment, saveLeaveType, setEmployeeState } from "../modules/hr/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let hr: Ctx, nobody: Ctx, ann: string, bob: string;
const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const at = (d: string, h: number) => `${d}T${String(h).padStart(2, "0")}:00:00Z`;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("hrrep");
  await installModules(t, catalogue, ["hr"]);
  hr = await newUser(t, "hana", "Owner");
  const roles = await listRoles(hr);
  await setUserRoles(hr, hr.userId, ["Owner", "HR Officer"].map((n) => roles.find((r) => r.name === n)!.id));
  nobody = await newUser(t, "nobody");
  const dep = await saveDepartment(hr, { name: "Kitchen" });
  ann = (await createEmployee(hr, { name: "Ann Rahman", departmentId: dep.id, hireDate: "2024-03-01" })).id;
  bob = (await createEmployee(hr, { name: "Bob Karim", hireDate: "2025-05-01" })).id;
});
afterAll(closePools);

describe("people reports", () => {
  it("counts headcount by department and hiring year, with leavers apart", async () => {
    await setEmployeeState(hr, bob, "left");
    expect((await headcountReport(hr, "department")).map((r) => [r.label, r.active, r.left])).toEqual([["Kitchen", 1, 0], ["-", 0, 1]]);
    expect((await headcountReport(hr, "year")).map((r) => [r.label, r.active, r.left]).sort()).toEqual([["2024", 1, 0], ["2025", 0, 1]]);
    expect((await headcountReport(hr, "job")).length).toBe(1);
    expect((await headcountReport(hr, "manager")).length).toBe(1);
  });

  it("adds up time off days this year by employee, type and month", async () => {
    const type = await saveLeaveType(hr, { name: "Casual", paid: true });
    const l = await requestLeave(hr, { employeeId: ann, typeId: type.id, dateFrom: `${new Date().getFullYear()}-01-12`, dateTo: `${new Date().getFullYear()}-01-13` });
    await decideLeave(hr, l.id, "approve");
    const byType = await leaveReport(hr, { by: "type" });
    expect(byType).toEqual([{ key: "Casual", label: "Casual", approved: "2.00", requested: "0.00", refused: "0.00" }]);
    expect((await leaveReport(hr, { by: "employee" }))[0]).toMatchObject({ label: "Ann Rahman", approved: "2.00" });
    expect((await leaveReport(hr, { by: "month" }))[0]!.label).toMatch(/-01$/);
  });

  it("adds up hours worked and overtime over the last days", async () => {
    // Days far enough back that the windows below do not depend on the time of day the test runs.
    await addAttendance(hr, { employeeId: ann, checkIn: at(day(-5), 8), checkOut: at(day(-5), 18) }); // 10 h, 2 over the default 8
    await addAttendance(hr, { employeeId: ann, checkIn: at(day(-2), 9), checkOut: at(day(-2), 13) }); // 4 h
    const rows = await attendanceReport(hr, { days: 7 });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: "Ann Rahman", days: 2, hours: "14.00", overtime: "2.00" });
    expect((await attendanceReport(hr, { days: 3 }))[0]).toMatchObject({ days: 1, hours: "4.00", overtime: "0.00" });
    expect(await attendanceReport(hr, { days: 1 })).toEqual([]);
  });

  it("refuses people without access", async () => {
    await expect(headcountReport(nobody, "department")).rejects.toThrow();
    await expect(leaveReport(nobody, { by: "type" })).rejects.toThrow();
    await expect(attendanceReport(nobody)).rejects.toThrow();
  });
});
