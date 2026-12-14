import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee } from "../modules/hr/service";
import { confirmRun, createContract, createRun, deleteAdjustment, listAdjustments, listSlips, recomputeRun, saveAdjustment, setAdjustmentState, slipTotals } from "../modules/payroll/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, officer: Ctx, ann: Ctx, annEmp: string, bobEmp: string;
const line = async (runId: string, emp: string, name: string) => (await listSlips(boss, { runId, employeeId: emp }))[0]!.lines.find((l) => l.name === name);

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("payadj");
  await installModules(t, catalogue, ["payroll"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Payroll Manager", "HR Officer"].map(id));
  officer = await newUser(t, "olga");
  await setUserRoles(boss, officer.userId, [id("Payroll Officer")]);
  ann = await newUser(t, "ann");
  await setUserRoles(boss, ann.userId, [id("Employee"), id("Payroll Employee")]);
  annEmp = (await createEmployee(boss, { name: "Ann Rahman", userId: ann.userId })).id;
  bobEmp = (await createEmployee(boss, { name: "Bob Karim" })).id;
  await createContract(officer, { employeeId: annEmp, basic: "20000", startDate: "2027-01-01" });
  await createContract(officer, { employeeId: bobEmp, basic: "30000", startDate: "2027-01-01" });
});
afterAll(closePools);

describe("payslip adjustments", () => {
  it("refuses a total on a one-off adjustment, or one below the monthly amount", async () => {
    await expect(saveAdjustment(officer, { employeeId: annEmp, name: "Bonus", kind: "earning", amount: "100", startMonth: "2027-01", total: "500" })).rejects.toThrow("monthly");
    await expect(saveAdjustment(officer, { employeeId: annEmp, name: "Loan", kind: "deduction", amount: "1000", startMonth: "2027-01", recurring: true, total: "500" })).rejects.toThrow("less than");
    await expect(saveAdjustment(ann, { employeeId: annEmp, name: "Bonus", kind: "earning", amount: "100", startMonth: "2027-01" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("pays a one-off bonus once and a loan in instalments up to its total", async () => {
    const bonus = await saveAdjustment(officer, { employeeId: annEmp, name: "Eid bonus", kind: "earning", amount: "5000", startMonth: "2027-01" });
    const loan = await saveAdjustment(officer, { employeeId: annEmp, name: "Salary advance", kind: "deduction", amount: "4000", startMonth: "2027-01", recurring: true, total: "10000" });
    await saveAdjustment(officer, { employeeId: bobEmp, name: "Later bonus", kind: "earning", amount: "999", startMonth: "2027-06" });

    const jan = await createRun(officer, "2027-01");
    const s1 = (await listSlips(boss, { runId: jan.id, employeeId: annEmp }))[0]!;
    expect([s1.gross, s1.deductions, s1.net]).toEqual(["25000.00", "4000.00", "21000.00"]);
    expect(s1.lines.find((l) => l.name === "Eid bonus")?.adjustment_id).toBe(bonus.id);
    // Bob's starts in June.
    expect((await line(jan.id, bobEmp, "Later bonus"))).toBeUndefined();
    // A draft run doesn't count as paid; working it out again doesn't double anything.
    await recomputeRun(officer, jan.id);
    expect((await listAdjustments(officer, { id: loan.id }))[0]).toMatchObject({ paid: "0.00", remaining: "10000.00", state: "running" });
    await confirmRun(boss, jan.id);
    expect((await listAdjustments(officer, { id: bonus.id }))[0]).toMatchObject({ state: "done", paid: "5000.00", slips: 1 });
    expect((await listAdjustments(officer, { id: loan.id }))[0]).toMatchObject({ state: "running", paid: "4000.00", remaining: "6000.00" });

    const feb = await createRun(officer, "2027-02");
    expect(await line(feb.id, annEmp, "Eid bonus")).toBeUndefined();
    expect((await line(feb.id, annEmp, "Salary advance"))?.amount).toBe("4000.00");
    await confirmRun(boss, feb.id);
    // The last instalment is only what is left of the total.
    const mar = await createRun(officer, "2027-03");
    expect((await line(mar.id, annEmp, "Salary advance"))?.amount).toBe("2000.00");
    await confirmRun(boss, mar.id);
    expect((await listAdjustments(officer, { id: loan.id }))[0]).toMatchObject({ state: "done", paid: "10000.00", remaining: "0.00" });
    const apr = await createRun(officer, "2027-04");
    expect(await line(apr.id, annEmp, "Salary advance")).toBeUndefined();

    // Used adjustments keep their amounts; raising the total starts it again.
    await expect(saveAdjustment(officer, { id: loan.id, employeeId: annEmp, name: "Salary advance", kind: "deduction", amount: "3000", startMonth: "2027-01", recurring: true, total: "10000" })).rejects.toThrow("already used");
    const more = await saveAdjustment(officer, { id: loan.id, employeeId: annEmp, name: "Salary advance", kind: "deduction", amount: "4000", startMonth: "2027-01", recurring: true, total: "12000" });
    expect(more.state).toBe("running");
    await expect(deleteAdjustment(officer, loan.id)).rejects.toThrow("End it instead");
    expect((await setAdjustmentState(officer, loan.id, "done")).state).toBe("done");
  });

  it("totals payslips in the database, per group too", async () => {
    const all = (await slipTotals(boss, { months: ["2027-01"] }))[0]!;
    expect(all).toMatchObject({ count: 2, gross: "55000.00", deductions: "4000.00", net: "51000.00" });
    const byEmp = await slipTotals(boss, { months: ["2027-0"] }, "employee");
    expect(byEmp.find((g) => g.key === "Ann Rahman")?.count).toBe(4);
    // People see only their own confirmed payslips, and their totals.
    expect((await slipTotals(ann, {}))[0]!.count).toBe(3);
    expect((await listSlips(boss, { employees: ["bob"], statuses: ["confirmed"] })).map((x) => x.month.slice(0, 7))).toEqual(["2027-03", "2027-02", "2027-01"]);
  });
  it("never pays an adjustment twice from two draft runs", async () => {
    const cat = await createEmployee(boss, { name: "Cat Das" });
    await createContract(officer, { employeeId: cat.id, basic: "10000", startDate: "2027-07-01" });
    const once = await saveAdjustment(officer, { employeeId: cat.id, name: "Joining bonus", kind: "earning", amount: "2000", startMonth: "2027-07" });
    const capped = await saveAdjustment(officer, { employeeId: cat.id, name: "Laptop loan", kind: "deduction", amount: "3000", startMonth: "2027-07", recurring: true, total: "4000" });
    const jul = await createRun(officer, "2027-07");
    const aug = await createRun(officer, "2027-08");
    // Both drafts hold the bonus and a full instalment, since neither has been confirmed.
    expect((await line(aug.id, cat.id, "Joining bonus"))?.amount).toBe("2000.00");
    await confirmRun(boss, jul.id);
    await expect(confirmRun(boss, aug.id)).rejects.toThrow("Work the run out again");
    await recomputeRun(officer, aug.id);
    expect(await line(aug.id, cat.id, "Joining bonus")).toBeUndefined();
    expect((await line(aug.id, cat.id, "Laptop loan"))?.amount).toBe("1000.00");
    await confirmRun(boss, aug.id);
    expect((await listAdjustments(officer, { id: once.id }))[0]).toMatchObject({ paid: "2000.00", state: "done" });
    expect((await listAdjustments(officer, { id: capped.id }))[0]).toMatchObject({ paid: "4000.00", state: "done" });
  });
});
