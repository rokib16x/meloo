import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteAccrualPlan, listAccrualPlans, runAccruals, saveAccrualPlan } from "../modules/hr/accrual";
import { createEmployee, listLeaveTypes, setEmployeeState } from "../modules/hr/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, hr: Ctx, staff: Ctx, annual: string;
const first = (offsetMonths: number) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offsetMonths, 1)).toISOString().slice(0, 10); };
const total = async (name: string) => Number((await withTenant(t, async (tx) => (await tx.query("SELECT COALESCE(sum(a.days), 0)::text AS d FROM hr_allocation a JOIN hr_employee e ON e.id = a.employee_id WHERE e.name = $1", [name])).rows[0].d)));

beforeAll(async () => {
  await freshDb();
  t = await newTenant("accrual");
  await installModules(t, catalogue, ["hr"]);
  hr = await newUser(t, "hana", "Owner");
  const roles = await listRoles(hr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(hr, hr.userId, ["Owner", "HR Officer"].map(id));
  staff = await newUser(t, "sam");
  await setUserRoles(hr, staff.userId, [id("Employee")]);
  annual = (await listLeaveTypes(hr)).find((x) => x.name === "Annual leave")!.id;
  await createEmployee(hr, { name: "Veteran", hireDate: first(-6) });
  await createEmployee(hr, { name: "New this month", hireDate: first(0) });
  await createEmployee(hr, { name: "Starts next month", hireDate: first(1) });
  await createEmployee(hr, { name: "No hire date" });
  const gone = await createEmployee(hr, { name: "Left already", hireDate: first(-6) });
  await setEmployeeState(hr, gone.id, "left");
});
afterAll(closePools);

describe("leave accrual plans", () => {
  it("credit each month from the start to the current one, to eligible people only", async () => {
    const plan = await saveAccrualPlan(hr, { name: "Annual leave 1.5 a month", typeId: annual, daysPerMonth: "1.5", startsOn: first(-2) });
    expect(await runAccruals(t)).toBe(4); // Veteran for 3 months, New this month for this month
    expect(await total("Veteran")).toBe(4.5);
    expect(await total("New this month")).toBe(1.5);
    for (const n of ["Starts next month", "No hire date", "Left already"]) expect(await total(n)).toBe(0);
    expect((await listAccrualPlans(hr))[0]).toMatchObject({ id: plan, credited: 4, type_name: "Annual leave" });
  });

  it("never credit a month twice, and wait out the service period for new plans", async () => {
    expect(await runAccruals(t)).toBe(0);
    expect(await total("Veteran")).toBe(4.5);
    await saveAccrualPlan(hr, { name: "Long service bonus", typeId: annual, daysPerMonth: "0.5", afterMonths: 3, startsOn: first(-1) });
    expect(await runAccruals(t)).toBe(2); // Veteran, for last month and this month; the new hire has not served 3 months
    expect(await total("Veteran")).toBe(5.5);
    expect(await total("New this month")).toBe(1.5);
  });

  it("stop when switched off, keep the days already credited when deleted, and need HR rights", async () => {
    const [a, b] = await listAccrualPlans(hr);
    await saveAccrualPlan(hr, { id: a!.id, name: a!.name, typeId: a!.type_id, daysPerMonth: a!.days_per_month, startsOn: a!.starts_on, isActive: false });
    await saveAccrualPlan(hr, { id: b!.id, name: b!.name, typeId: b!.type_id, daysPerMonth: b!.days_per_month, afterMonths: b!.after_months, startsOn: b!.starts_on, isActive: false });
    expect(await runAccruals(t, `${first(1).slice(0, 7)}-15`)).toBe(0);
    await deleteAccrualPlan(hr, a!.id);
    expect(await total("Veteran")).toBe(5.5);
    expect(await listAccrualPlans(hr)).toHaveLength(1);
    await expect(saveAccrualPlan(staff, { name: "x", typeId: annual, daysPerMonth: "1", startsOn: first(0) })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveAccrualPlan(hr, { name: "x", typeId: annual, daysPerMonth: "0", startsOn: first(0) })).rejects.toThrow(/more than 0/);
    await expect(saveAccrualPlan(hr, { name: "Long service bonus", typeId: annual, daysPerMonth: "1", startsOn: first(0) })).rejects.toThrow(/already exists/);
  });
});
