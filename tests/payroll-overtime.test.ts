import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addAttendance } from "../modules/hr/attendance";
import { createEmployee } from "../modules/hr/service";
import { createContract, createRun, listContracts, listSlips, recomputeRun } from "../modules/payroll/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let t: string, boss: Ctx, annEmp: string, bobEmp: string;
// March 2027: Friday and Saturday are the weekend, 23 working days. Eight working hours a day.
const MONTH = "2027-03";
const shift = (day: string, from: string, to: string) => addAttendance(boss, { employeeId: annEmp, checkIn: `${day}T${from}:00Z`, checkOut: `${day}T${to}:00Z` });

beforeAll(async () => {
  await freshDb();
  t = await newTenant("overtime");
  await installModules(t, catalogue, ["payroll", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Payroll Manager", "Chief Accountant", "HR Officer"].map(id));
  annEmp = (await createEmployee(boss, { name: "Ann Rahman" })).id;
  bobEmp = (await createEmployee(boss, { name: "Bob Karim" })).id;
});
afterAll(closePools);

describe("overtime pay", () => {
  it("pays hours above the daily hours at the contract's multiple of the hourly rate", async () => {
    // Hourly rate: 23000 / (23 days x 8 h) = 125. Double time = 250 an hour.
    await createContract(boss, { employeeId: annEmp, basic: "23000", startDate: "2027-01-01", overtimeMultiplier: "2" });
    await createContract(boss, { employeeId: bobEmp, basic: "23000", startDate: "2027-01-01" });
    await shift("2027-03-01", "08:00", "18:00"); // 10 h: 2 h over
    await shift("2027-03-02", "08:00", "20:30"); // 12.5 h: 4.5 h over
    await shift("2027-03-03", "09:00", "16:00"); // 7 h: none over
    await addAttendance(boss, { employeeId: bobEmp, checkIn: "2027-03-01T08:00:00Z", checkOut: "2027-03-01T20:00:00Z" });
    const run = await createRun(boss, MONTH);
    const slips = await listSlips(boss, { runId: run.id });
    const ann = slips.find((s) => s.employee_name === "Ann Rahman")!;
    expect(ann).toMatchObject({ earnings: "1625.00", gross: "24625.00", net: "24625.00" });
    expect(ann.lines.find((l) => l.name.startsWith("Overtime"))).toMatchObject({ name: "Overtime (6.5 h at 2x)", kind: "earning", amount: "1625.00" });
    // A contract without a multiplier pays no overtime, however long the days were.
    const bob = slips.find((s) => s.employee_name === "Bob Karim")!;
    expect(bob).toMatchObject({ earnings: "0.00", gross: "23000.00" });
    expect(bob.lines.some((l) => l.name.startsWith("Overtime"))).toBe(false);
  });

  it("is worked out again when attendance changes, and ignores work outside the month and shifts still open", async () => {
    await shift("2027-02-28", "08:00", "22:00"); // February: not this month
    const run = (await listSlips(boss, {})).find((s) => s.employee_name === "Ann Rahman")!.run_id;
    await shift("2027-03-07", "08:00", "17:00"); // 9 h: 1 h over
    await addAttendance(boss, { employeeId: annEmp, checkIn: "2027-03-30T08:00:00Z" }); // still checked in: not counted yet
    await recomputeRun(boss, run);
    const ann = (await listSlips(boss, { runId: run })).find((s) => s.employee_name === "Ann Rahman")!;
    expect(ann.lines.find((l) => l.name.startsWith("Overtime"))?.amount).toBe("1875.00");
  });

  it("keeps the contract's rate and refuses a silly one", async () => {
    const c = (await listContracts(boss, { employeeId: annEmp }))[0]!;
    expect(c.overtime_multiplier).toBe("2.00");
    await expect(createContract(boss, { employeeId: bobEmp, basic: "1000", startDate: "2030-01-01", overtimeMultiplier: "0" })).rejects.toBeInstanceOf(UserError);
    await expect(createContract(boss, { employeeId: bobEmp, basic: "1000", startDate: "2030-01-01", overtimeMultiplier: "abc" })).rejects.toBeInstanceOf(UserError);
  });
});
