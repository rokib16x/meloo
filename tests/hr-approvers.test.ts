import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee, listLeaveTypes, requestLeave, updateEmployee } from "../modules/hr/service";
import { createExpense, saveCategory } from "../modules/expenses/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let hr: Ctx, lead: Ctx, deputy: Ctx, ann: Ctx;
let annEmp: string, deputyEmp: string;
const next = (n: number) => { const x = new Date(); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
// A working day (Sunday to Thursday) about n days ahead.
const workday = (n: number) => { const x = new Date(); x.setUTCDate(x.getUTCDate() + n); while ([5, 6].includes(x.getUTCDay())) x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("hrappr");
  await installModules(t, catalogue, ["hr", "expenses"]);
  hr = await newUser(t, "hana", "Owner");
  const roles = await listRoles(hr);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(hr, hr.userId, ["Owner", "HR Officer", "Expenses Officer"].map(id));
  lead = await newUser(t, "lena");
  deputy = await newUser(t, "dina");
  ann = await newUser(t, "ann");
  await setUserRoles(hr, lead.userId, [id("Team Lead")]);
  await setUserRoles(hr, deputy.userId, [id("Team Lead")]);
  await setUserRoles(hr, ann.userId, [id("Employee"), id("Expenses Employee")]);
  const leadEmp = (await createEmployee(hr, { name: "Lena Lead", userId: lead.userId })).id;
  deputyEmp = (await createEmployee(hr, { name: "Dina Deputy", userId: deputy.userId })).id;
  annEmp = (await createEmployee(hr, { name: "Ann Rahman", userId: ann.userId, managerId: leadEmp })).id;
});
afterAll(closePools);

describe("approvers per app", () => {
  it("sends time off to the manager unless someone else is named", async () => {
    const type = (await listLeaveTypes(hr)).find((x) => x.name === "Unpaid leave")!;
    expect((await requestLeave(ann, { typeId: type.id, dateFrom: workday(40) })).approver_id).toBe(lead.userId);
    await updateEmployee(hr, annEmp, { leaveApproverId: deputyEmp });
    expect((await requestLeave(ann, { typeId: type.id, dateFrom: workday(50) })).approver_id).toBe(deputy.userId);
  });

  it("sends expense claims to the named expense approver", async () => {
    const cat = await saveCategory(hr, { name: "Road trips" });
    expect((await createExpense(ann, { categoryId: cat.id, description: "Bus", expenseDate: next(0), amount: "12.00" })).approver_id).toBe(lead.userId);
    await updateEmployee(hr, annEmp, { expenseApproverId: deputyEmp });
    expect((await createExpense(ann, { categoryId: cat.id, description: "Taxi", expenseDate: next(0), amount: "20.00" })).approver_id).toBe(deputy.userId);
  });
});
