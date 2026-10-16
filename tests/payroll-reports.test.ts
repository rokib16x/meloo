import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee } from "../modules/hr/service";
import { payslipReport } from "../modules/payroll/reports";
import { confirmRun, createContract, createRun, saveComponent } from "../modules/payroll/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ann: Ctx, nobody: Ctx, annEmp: string, bobEmp: string;

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("payrep");
  await installModules(t, catalogue, ["payroll", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Payroll Manager", "Chief Accountant", "HR Officer"].map(id));
  ann = await newUser(t, "ann");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, ann.userId, [id("Employee"), id("Payroll Employee")]);
  annEmp = (await createEmployee(boss, { name: "Ann Rahman", userId: ann.userId })).id;
  bobEmp = (await createEmployee(boss, { name: "Bob Karim" })).id;
  const housing = await saveComponent(boss, { name: "Housing", kind: "earning", calc: "fixed" });
  const tax = await saveComponent(boss, { name: "Income tax", kind: "deduction", calc: "percent" });
  await createContract(boss, { employeeId: annEmp, basic: "20000", startDate: "2027-01-01", lines: [{ componentId: housing.id, value: "5000" }, { componentId: tax.id, value: "10" }] });
  await createContract(boss, { employeeId: bobEmp, basic: "10000", startDate: "2027-01-01" });
});
afterAll(closePools);

describe("payslip reports", () => {
  it("leave drafts out, then add up confirmed payslips by month, employee, department and component", async () => {
    const run = await createRun(boss, "2027-02");
    expect(await payslipReport(boss, { by: "month", year: 2027 })).toEqual([]);
    await confirmRun(boss, run.id);

    // Ann: gross 25000, tax 2000 (10% of 20000) -> net 23000. Bob: 10000.
    expect(await payslipReport(boss, { by: "month", year: 2027 })).toEqual([{ key: "2027-02", label: "2027-02", kind: null, slips: 2, gross: "35000.00", deductions: "2000.00", net: "33000.00" }]);
    expect((await payslipReport(boss, { by: "employee", year: 2027 })).map((r) => [r.label, r.net])).toEqual([["Ann Rahman", "23000.00"], ["Bob Karim", "10000.00"]]);
    expect((await payslipReport(boss, { by: "department", year: 2027 })).map((r) => [r.label, r.slips])).toEqual([["-", 2]]);
    const comps = await payslipReport(boss, { by: "component", year: 2027 });
    expect(comps.map((r) => [r.label, r.kind, r.net])).toEqual([["Basic salary", "earning", "30000.00"], ["Housing", "earning", "5000.00"], ["Income tax", "deduction", "2000.00"]]);
    expect(await payslipReport(boss, { by: "month", year: 2026 })).toEqual([]);
  });

  it("shows a person only their own payslips and refuses people without access", async () => {
    expect((await payslipReport(ann, { by: "employee", year: 2027 })).map((r) => r.label)).toEqual(["Ann Rahman"]);
    await expect(payslipReport(nobody, { by: "month" })).rejects.toThrow();
  });
});
