import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { trialBalance } from "../modules/accounting/service";
import { createEmployee, decideLeave, listLeaveTypes, requestLeave } from "../modules/hr/service";
import { confirmRun, createContract, listComponents, createRun, deleteRun, endContract, listContracts, listRuns, listSlips, payRun, recomputeRun, saveComponent } from "../modules/payroll/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, officer: Ctx, ann: Ctx, bob: Ctx, annEmp: string, bobEmp: string;
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";
// March 2027 starts on a Monday; Friday and Saturday are the weekend, which leaves 23 working days.
const MONTH = "2027-03";

beforeAll(async () => {
  await freshDb();
  t = await newTenant("pay");
  await installModules(t, catalogue, ["payroll", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "Payroll Manager", "Chief Accountant", "HR Officer"].map(id));
  officer = await newUser(t, "olga");
  await setUserRoles(boss, officer.userId, [id("Payroll Officer")]);
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  await setUserRoles(boss, ann.userId, [id("Employee"), id("Payroll Employee")]);
  await setUserRoles(boss, bob.userId, [id("Employee"), id("Payroll Employee")]);
  annEmp = (await createEmployee(boss, { name: "Ann Rahman", userId: ann.userId })).id;
  bobEmp = (await createEmployee(boss, { name: "Bob Karim", userId: bob.userId })).id;
});
afterAll(closePools);

describe("contracts", () => {
  it("hold a basic salary and components, and never overlap for one person", async () => {
    const housing = await saveComponent(officer, { name: "Housing allowance", kind: "earning", calc: "fixed" });
    const transport = await saveComponent(officer, { name: "Transport", kind: "earning", calc: "percent" });
    const tax = await saveComponent(officer, { name: "Income tax", kind: "deduction", calc: "percent" });
    const pf = await saveComponent(officer, { name: "Provident fund", kind: "deduction", calc: "fixed" });
    const c = await createContract(officer, { employeeId: annEmp, basic: "23000.00", startDate: "2027-01-01", lines: [{ componentId: housing.id, value: "5000" }, { componentId: transport.id, value: "10" }, { componentId: tax.id, value: "5" }, { componentId: pf.id, value: "500" }] });
    await createContract(officer, { employeeId: bobEmp, basic: "20000", startDate: "2027-01-01" });
    await expect(createContract(officer, { employeeId: annEmp, basic: "1000", startDate: "2027-06-01" })).rejects.toThrow(/overlaps/);
    await expect(createContract(officer, { employeeId: annEmp, basic: "0", startDate: "2027-06-01" })).rejects.toBeInstanceOf(UserError);
    await expect(createContract(ann, { employeeId: annEmp, basic: "1000", startDate: "2028-01-01" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listContracts(officer, { employeeId: annEmp }))[0]!.lines.map((l) => l.name)).toEqual(["Housing allowance", "Transport", "Income tax", "Provident fund"]);
    expect(c.basic).toBe("23000.00");
  });
});

describe("a pay run", () => {
  it("works out each payslip: components, percentages and unpaid leave from the days actually worked", async () => {
    const unpaid = (await listLeaveTypes(boss)).find((x) => x.name === "Unpaid leave")!.id;
    const leave = await requestLeave(boss, { employeeId: annEmp, typeId: unpaid, dateFrom: "2027-03-08", dateTo: "2027-03-09" });
    await decideLeave(boss, leave.id, "approve");
    const run = await createRun(officer, MONTH);
    const slips = await listSlips(officer, { runId: run.id });
    const a = slips.find((s) => s.employee_name === "Ann Rahman")!;
    expect(a).toMatchObject({ basic: "23000.00", earnings: "7300.00", unpaid_days: "2.00", unpaid_deduction: "2000.00", gross: "28300.00", deductions: "1650.00", net: "26650.00" });
    expect(a.lines.map((l) => [l.name, l.kind, l.amount])).toEqual([
      ["Basic salary", "earning", "23000.00"], ["Housing allowance", "earning", "5000.00"], ["Transport", "earning", "2300.00"], ["Income tax", "deduction", "1150.00"], ["Provident fund", "deduction", "500.00"], ["Unpaid leave (2 days)", "deduction", "2000.00"],
    ]);
    expect(slips.find((s) => s.employee_name === "Bob Karim")).toMatchObject({ gross: "20000.00", net: "20000.00" });
    const [row] = await listRuns(officer);
    expect(row).toMatchObject({ status: "draft", slips: 2, gross: "48300.00", net: "46650.00" });
    await expect(createRun(officer, MONTH)).rejects.toThrow(/already a pay run/);
  });

  it("can be worked out again while it is a draft", async () => {
    const [run] = await listRuns(officer);
    const pfId = (await listComponents(officer)).find((c) => c.name === "Provident fund")!.id;
    await saveComponent(officer, { id: pfId, name: "Provident fund", isActive: false });
    expect(await recomputeRun(officer, run!.id)).toBe(2);
    expect((await listSlips(officer, { runId: run!.id })).find((s) => s.employee_name === "Ann Rahman")).toMatchObject({ deductions: "1150.00", net: "27150.00" });
    await saveComponent(officer, { id: pfId, name: "Provident fund", isActive: true });
    await recomputeRun(officer, run!.id);
  });

  it("is confirmed by a manager, booked to the ledger, and then frozen; people see only their own confirmed payslip", async () => {
    const [run] = await listRuns(officer);
    expect(await listSlips(ann)).toEqual([]); // still a draft
    await expect(confirmRun(officer, run!.id)).rejects.toBeInstanceOf(ForbiddenError);
    const done = await confirmRun(boss, run!.id);
    expect(done).toMatchObject({ status: "confirmed", number: expect.stringMatching(/^PAY-/) });
    expect(await bal("5310")).toBe("48300.00");
    expect(await bal("2300")).toBe("-46650.00");
    expect(await bal("2310")).toBe("-1650.00");
    expect((await listSlips(ann)).map((s) => s.employee_name)).toEqual(["Ann Rahman"]);
    expect((await listSlips(bob)).map((s) => s.employee_name)).toEqual(["Bob Karim"]);
    await expect(recomputeRun(officer, run!.id)).rejects.toThrow(/draft/);
    await expect(deleteRun(officer, run!.id)).rejects.toThrow();
    await expect(withTenant(t, (tx) => tx.query("UPDATE pay_slip SET basic = 1, gross = 1 - unpaid_deduction + earnings, net = 0 WHERE run_id = $1", [run!.id]))).rejects.toThrow();
    await expect(withTenant(t, (tx) => tx.query("DELETE FROM pay_slip_line"))).rejects.toThrow();
  });

  it("is paid out of the bank, which clears what was owed", async () => {
    const [run] = await listRuns(officer);
    await expect(payRun(officer, run!.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await payRun(boss, run!.id)).status).toBe("paid");
    expect(await bal("2300")).toBe("0.00");
    expect(await bal("1010")).toBe("-46650.00");
    await expect(payRun(boss, run!.id)).rejects.toThrow(/already paid/);
    expect((await listSlips(ann))[0]!.status).toBe("paid");
  });

  it("is refused for a month nobody has a contract in, and a contract can be ended", async () => {
    await expect(createRun(officer, "2026-01")).rejects.toThrow(/Nobody/);
    const c = (await listContracts(officer, { employeeId: bobEmp }))[0]!;
    await expect(endContract(officer, c.id, "2026-12-31")).rejects.toBeInstanceOf(UserError);
    await endContract(officer, c.id, "2027-03-31");
    const next = await createRun(officer, "2027-04");
    expect((await listSlips(officer, { runId: next.id })).map((s) => s.employee_name)).toEqual(["Ann Rahman"]);
    await deleteRun(officer, next.id);
  });
});

describe("payroll over the API", () => {
  it("lists payslips and runs", async () => {
    const { handle } = await import("../src/platform/api/http");
    const { createApiToken } = await import("../src/platform/api/tokens");
    const W = await createApiToken(boss, "w", "write");
    const call = async (method: string, path: string, body?: unknown) => {
      const [p] = path.split("?");
      const res = await handle(new Request(`http://x/api/v1/${path}`, { method, headers: { authorization: `Bearer ${W}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), p!.split("/"));
      return { status: res.status, json: await res.json() };
    };
    const slips = await call("GET", "payslips?sort=-month");
    expect(slips.status).toBe(200);
    expect(slips.json.data[0]).toMatchObject({ employeeName: expect.any(String), status: "paid" });
    const run = await call("POST", "pay-runs", { month: "2027-04-01" });
    expect(run.status).toBe(201);
    expect((await call("POST", `pay-runs/${run.json.data.id}/confirm`, {})).status).toBe(200);
    const contracts = await call("GET", "pay-contracts");
    expect(contracts.json.data[0].lines).toBeDefined();
  });
});
