import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getMove, listJournals, trialBalance } from "../modules/accounting/service";
import { createEmployee } from "../modules/hr/service";
import { createExpense, decideExpense, deleteExpense, getExpense, listCategories, listExpenses, payExpense, saveCategory, submitExpense, updateExpense } from "../modules/expenses/service";
import { catalogue as cat } from "../modules/index";
import { attachFile } from "../src/platform/files/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { getStates, installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, lead: Ctx, ann: Ctx, bob: Ctx, nobody: Ctx, travel: string, bank: string;
const TODAY = new Date().toISOString().slice(0, 10);
const bal = async (code: string) => (await trialBalance(boss)).rows.find((r) => r.code === code)?.balance ?? "0.00";
const receipt = (c: Ctx, id: string) => attachFile(c, cat, { entity: "expenses.expense", recordId: id, name: "receipt.txt", data: Buffer.from("Taxi 450") });

beforeAll(async () => {
  await freshDb();
  t = await newTenant("exp");
  await installModules(t, catalogue, ["expenses", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "HR Officer", "Expenses Officer", "Chief Accountant"].map(id));
  lead = await newUser(t, "lena");
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  nobody = await newUser(t, "nobody");
  await setUserRoles(boss, lead.userId, [id("Expenses Approver")]);
  await setUserRoles(boss, ann.userId, [id("Expenses Employee")]);
  await setUserRoles(boss, bob.userId, [id("Expenses Employee")]);
  await createEmployee(boss, { name: "Boss Person", userId: boss.userId });
  const leadEmp = await createEmployee(boss, { name: "Lena Lead", userId: lead.userId });
  await createEmployee(boss, { name: "Ann Rahman", userId: ann.userId, managerId: leadEmp.id });
  await createEmployee(boss, { name: "Bob Karim", userId: bob.userId });
  travel = (await listCategories(boss)).find((c) => c.name === "Travel")!.id;
  bank = (await listJournals(boss)).find((j) => j.code === "BNK")!.id;
});
afterAll(closePools);

describe("claims", () => {
  it("come with usual categories and the accounting glue switches on by itself", async () => {
    expect((await listCategories(ann)).map((c) => c.name)).toEqual(["Fuel", "Meals", "Other", "Phone and internet", "Supplies", "Travel"]);
    expect((await withTenant(t, getStates)).get("expenses_accounting")).toBe("installed");
    await expect(saveCategory(ann, { name: "Sneaky" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("start as drafts for the person writing them, sent to their manager once a receipt is attached", async () => {
    const e = await createExpense(ann, { categoryId: travel, description: "Taxi to the supplier", expenseDate: TODAY, amount: "450" });
    expect(e).toMatchObject({ number: "EXP-00001", state: "draft", amount: "450.00", approver_id: lead.userId });
    await expect(createExpense(ann, { categoryId: travel, description: "x", expenseDate: TODAY, amount: "0" })).rejects.toBeInstanceOf(UserError);
    await expect(createExpense(ann, { categoryId: travel, description: "x", expenseDate: "2999-01-01", amount: "5" })).rejects.toThrow("future");
    await expect(createExpense(nobody, { categoryId: travel, description: "x", expenseDate: TODAY, amount: "5" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(submitExpense(ann, e.id)).rejects.toThrow("receipt");
    await receipt(ann, e.id);
    expect((await submitExpense(ann, e.id)).state).toBe("submitted");
    await expect(updateExpense(ann, e.id, { amount: "1" })).rejects.toThrow("draft or a refused");
    await expect(deleteExpense(ann, e.id)).rejects.toThrow("draft");
  });

  it("are private: colleagues see nothing, the manager sees what was sent to them, officers see all", async () => {
    expect((await listExpenses(bob)).total).toBe(0);
    expect((await listExpenses(ann)).total).toBe(1);
    expect((await listExpenses(lead, { toDecide: true })).total).toBe(1);
    expect((await listExpenses(boss)).total).toBe(1);
    await expect(getExpense(bob, (await listExpenses(ann)).rows[0]!.id)).rejects.toThrow();
  });

  it("are refused with a reason, corrected and sent again", async () => {
    const id = (await listExpenses(ann)).rows[0]!.id;
    await expect(decideExpense(bob, id, "approve")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decideExpense(lead, id, "refuse")).rejects.toThrow("Say why");
    const refused = await decideExpense(lead, id, "refuse", "Wrong amount");
    expect(refused).toMatchObject({ state: "refused", decision_note: "Wrong amount", decided_by: lead.userId });
    const fixed = await updateExpense(ann, id, { amount: "420.50" });
    expect(fixed).toMatchObject({ state: "draft", amount: "420.50", decision_note: null });
    await submitExpense(ann, id);
  });

  it("when approved are booked as an expense owed to the employee", async () => {
    const id = (await listExpenses(ann)).rows[0]!.id;
    const before = { cost: await bal("5900"), owed: await bal("2300") };
    const ok = await decideExpense(lead, id, "approve");
    expect(ok.state).toBe("approved");
    expect(ok.move_id).toBeTruthy();
    const entry = await getMove(boss, ok.move_id!);
    expect(entry).toMatchObject({ journal_code: "PUR", total_debit: "420.50", total_credit: "420.50", ref: "EXP-00001" });
    expect(Number(await bal("5900")) - Number(before.cost)).toBeCloseTo(420.5, 2);
    expect(Number(await bal("2300")) - Number(before.owed)).toBeCloseTo(-420.5, 2);
    await expect(decideExpense(lead, id, "approve")).rejects.toThrow("isn't waiting");
  });

  it("nobody decides their own claim", async () => {
    const own = await createExpense(lead, { categoryId: travel, description: "Parking", expenseDate: TODAY, amount: "100" });
    await receipt(lead, own.id);
    await submitExpense(lead, own.id);
    await expect(decideExpense(lead, own.id, "approve")).rejects.toThrow("your own");
    expect((await decideExpense(boss, own.id, "approve")).state).toBe("approved");
  });

  it("are paid back by an officer, which clears what was owed", async () => {
    const id = (await listExpenses(ann)).rows[0]!.id;
    await expect(payExpense(ann, id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(payExpense(lead, id)).rejects.toBeInstanceOf(ForbiddenError);
    const before = { bank: await bal("1010"), owed: await bal("2300") };
    const paid = await payExpense(boss, id, { journalId: bank });
    expect(paid).toMatchObject({ state: "paid", paid_by: boss.userId, paid_on: TODAY });
    expect(paid.payment_move_id).toBeTruthy();
    expect(Number(await bal("1010")) - Number(before.bank)).toBeCloseTo(-420.5, 2);
    expect(Number(await bal("2300")) - Number(before.owed)).toBeCloseTo(420.5, 2);
    await expect(payExpense(boss, id)).rejects.toThrow("approved claim");
  });

  it("can be deleted only while drafts, and are totalled in the database", async () => {
    const d = await createExpense(bob, { categoryId: travel, description: "Draft", expenseDate: TODAY, amount: "10.10" });
    await createExpense(bob, { categoryId: travel, description: "Another", expenseDate: TODAY, amount: "20.20" });
    expect((await listExpenses(bob)).amount).toBe("30.30");
    await deleteExpense(bob, d.id);
    expect((await listExpenses(bob)).amount).toBe("20.20");
    expect((await listExpenses(boss, { states: ["paid"] })).total).toBe(1);
    expect((await listExpenses(boss, { toPay: true })).rows.map((r) => r.description)).toEqual(["Parking"]);
  });
});
