import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee, decideLeave, getEmployee, getPrivate, listEmployees, listLeaveTypes, requestLeave, saveDepartment, saveWorkLocation, listWorkLocations, savePrivate, updateEmployee } from "../modules/hr/service";
import { checkIn } from "../modules/hr/attendance";
import { addResumeLine, listCertificates, setEmployeeSkill, saveSkill, listSkills } from "../modules/hr/skills";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let hr: Ctx, ann: Ctx;
let lead: string, annEmp: string, bobEmp: string;
const day = (n: number) => { const x = new Date(); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("hrdir");
  await installModules(t, catalogue, ["hr"]);
  hr = await newUser(t, "hana", "Owner");
  const roles = await listRoles(hr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(hr, hr.userId, ["Owner", "HR Officer"].map(id));
  ann = await newUser(t, "ann");
  await setUserRoles(hr, ann.userId, [id("Employee")]);
  const dept = await saveDepartment(hr, { name: "Kitchen" });
  lead = (await createEmployee(hr, { name: "Lena Lead", departmentId: dept.id })).id;
  annEmp = (await createEmployee(hr, { name: "Ann Rahman", userId: ann.userId, departmentId: dept.id, managerId: lead, tags: ["Remote"] })).id;
  bobEmp = (await createEmployee(hr, { name: "Bob Karim", managerId: lead })).id;
});
afterAll(closePools);

describe("employee directory", () => {
  it("searches by manager, department, tag and skill", async () => {
    const byManager = await listEmployees(hr, { managers: ["lena"] });
    expect(byManager.rows.map((r) => r.name).sort()).toEqual(["Ann Rahman", "Bob Karim"]);
    expect((await listEmployees(hr, { departments: ["kitch"] })).rows.map((r) => r.name).sort()).toEqual(["Ann Rahman", "Lena Lead"]);
    expect((await listEmployees(hr, { tags: ["remote"] })).rows.map((r) => r.name)).toEqual(["Ann Rahman"]);
    await saveSkill(hr, { name: "Barista" });
    const barista = (await listSkills(hr)).find((s) => s.name === "Barista")!;
    await setEmployeeSkill(hr, bobEmp, barista.id, 3);
    expect((await listEmployees(hr, { skills: ["bari"] })).rows.map((r) => r.name)).toEqual(["Bob Karim"]);
  });

  it("shows who is at work and who is on time off today", async () => {
    expect((await getEmployee(hr, annEmp)).presence).toBe("absent");
    await checkIn(ann);
    expect((await getEmployee(hr, annEmp)).presence).toBe("present");
    expect((await listEmployees(hr, { presence: ["present"] })).rows.map((r) => r.name)).toEqual(["Ann Rahman"]);

    const type = (await listLeaveTypes(hr)).find((x) => x.name === "Sick leave")!;
    const leave = await requestLeave(hr, { employeeId: bobEmp, typeId: type.id, dateFrom: day(-3), dateTo: day(3) });
    await decideLeave(hr, leave.id, "approve");
    const bob = await getEmployee(hr, bobEmp);
    expect(bob.presence).toBe("leave");
    expect(bob.leave_type_name).toBe("Sick leave");
  });

  it("finds people whose papers run out soon", async () => {
    await savePrivate(hr, bobEmp, { visaExpiry: day(20) });
    await savePrivate(hr, annEmp, { passportExpiry: day(400) });
    expect((await listEmployees(hr, { papersExpiring: true })).rows.map((r) => r.name)).toEqual(["Bob Karim"]);
    expect((await getPrivate(hr, bobEmp))!.visa_expiry).toBe(day(20));
  });

  it("does not tell an employee whose papers run out", async () => {
    expect((await listEmployees(ann, { papersExpiring: true })).rows).toEqual([]);
    await savePrivate(ann, annEmp, { passportExpiry: day(10) });
    expect((await listEmployees(ann, { papersExpiring: true })).rows.map((r) => r.name)).toEqual(["Ann Rahman"]);
    await savePrivate(hr, annEmp, { passportExpiry: day(400) });
  });

  it("shows a birthday on the card only when the person shares it", async () => {
    await savePrivate(hr, annEmp, { birthday: "1990-05-09" });
    expect((await getEmployee(hr, annEmp)).public_birthday).toBeNull();
    await savePrivate(hr, annEmp, { birthdayPublic: true });
    expect((await getEmployee(hr, annEmp)).public_birthday).toBe("09 May");
  });

  it("lists certificates by whether they are still valid", async () => {
    await addResumeLine(hr, annEmp, { kind: "certificate", title: "First aid", dateFrom: day(-300), dateTo: day(30) });
    await addResumeLine(hr, bobEmp, { kind: "certificate", title: "Forklift", dateFrom: day(-900), dateTo: day(-5) });
    await addResumeLine(hr, bobEmp, { kind: "certificate", title: "Food hygiene" });
    const all = await listCertificates(hr);
    expect(all.map((c) => [c.title, c.status])).toEqual([["Forklift", "expired"], ["First aid", "expiring"], ["Food hygiene", "no_expiry"]]);
    expect((await listCertificates(hr, { status: ["expiring"] })).map((c) => c.employee_name)).toEqual(["Ann Rahman"]);
    await expect(listCertificates(ann)).rejects.toThrow();
  });

  it("keeps a work location per weekday", async () => {
    await saveWorkLocation(hr, { name: "Home" });
    const home = (await listWorkLocations(hr)).find((l) => l.name === "Home")!;
    await updateEmployee(hr, annEmp, { weekLocations: ["", "", home.id, "", "", "", ""] });
    const e = await getEmployee(hr, annEmp);
    expect(e.loc_wed).toBe(home.id);
    expect(e.loc_mon).toBeNull();
  });
});
