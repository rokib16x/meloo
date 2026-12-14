import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee } from "../modules/hr/service";
import {
  createExpense, decideExpense, expenseAnalysis, getExpense, listCategories, listExpenses, myExpenseTotals, payExpense, resetExpense, saveCategory, splitExpense, submitExpense, updateExpense,
} from "../modules/expenses/service";
import { catalogue as cat } from "../modules/index";
import { attachFile } from "../src/platform/files/service";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import type { Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser, withTenant } from "./helpers";

let t: string, boss: Ctx, lead: Ctx, ann: Ctx, bob: Ctx, travel: string, meals: string, mileage: string;
const TODAY = new Date().toISOString().slice(0, 10);
const receipt = (c: Ctx, id: string) => attachFile(c, cat, { entity: "expenses.expense", recordId: id, name: "receipt.txt", data: Buffer.from("receipt") });
const claim = (c: Ctx, input: Partial<Parameters<typeof createExpense>[1]>) => createExpense(c, { categoryId: travel, description: "Trip", expenseDate: TODAY, ...input });

beforeAll(async () => {
  await freshDb();
  t = await newTenant("expflow");
  await installModules(t, catalogue, ["expenses", "accounting"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "HR Officer", "Expenses Officer", "Chief Accountant"].map(id));
  lead = await newUser(t, "lena");
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  await setUserRoles(boss, lead.userId, [id("Expenses Approver")]);
  await setUserRoles(boss, ann.userId, [id("Expenses Employee")]);
  await setUserRoles(boss, bob.userId, [id("Expenses Employee")]);
  await createEmployee(boss, { name: "Boss Person", userId: boss.userId });
  const leadEmp = await createEmployee(boss, { name: "Lena Lead", userId: lead.userId });
  await createEmployee(boss, { name: "Ann Rahman", userId: ann.userId, managerId: leadEmp.id });
  await createEmployee(boss, { name: "Bob Karim", userId: bob.userId });
  const cats = await listCategories(boss);
  travel = cats.find((c) => c.name === "Travel")!.id;
  meals = cats.find((c) => c.name === "Meals")!.id;
  mileage = (await saveCategory(boss, { name: "Mileage", unitCost: "12.50", unitLabel: "km", code: "MIL", guideline: "Own car, per km driven" })).id;
});
afterAll(closePools);

describe("a kind with a price per unit", () => {
  it("asks for the quantity and works the amount out in SQL", async () => {
    const e = await claim(ann, { categoryId: mileage, quantity: "33.333", description: "Visit to the plant" });
    expect(e).toMatchObject({ amount: "416.66", quantity: "33.333", unit_price: "12.50" });
    await expect(claim(ann, { categoryId: mileage })).rejects.toThrow("quantity");
    await expect(claim(ann, { categoryId: mileage, quantity: "0.0001" })).rejects.toThrow();
    // Changing only the quantity reprices; moving to an ordinary kind keeps the total and drops the unit price.
    expect(await updateExpense(ann, e.id, { quantity: "10" })).toMatchObject({ amount: "125.00", unit_price: "12.50" });
    expect(await updateExpense(ann, e.id, { categoryId: travel })).toMatchObject({ amount: "125.00", unit_price: null, quantity: "1.000" });
    expect(await updateExpense(ann, e.id, { categoryId: travel, amount: "99.90" })).toMatchObject({ amount: "99.90", unit_price: null, quantity: "1.000" });
    const row = (await listCategories(ann)).find((c) => c.id === mileage)!;
    expect(row).toMatchObject({ unit_cost: "12.50", unit_label: "km", code: "MIL", guideline: "Own car, per km driven" });
  });

  it("refuses a negative price per unit", async () => {
    await expect(saveCategory(boss, { name: "Odd", unitCost: "0" })).rejects.toThrow("more than zero");
  });
});

describe("paid by the company", () => {
  it("is settled when approved: booked against the bank, nothing to pay back", async () => {
    const e = await claim(ann, { amount: "700.00", payer: "company", description: "Flight" });
    await receipt(ann, e.id);
    await submitExpense(ann, e.id);
    const done = await decideExpense(lead, e.id, "approve");
    expect(done).toMatchObject({ state: "paid", paid_on: TODAY, payer: "company" });
    expect(done.move_id).toBeTruthy();
    await expect(payExpense(boss, e.id)).rejects.toThrow("nothing to pay back");
    const lines = await withTenant(t, async (tx) => (await tx.query(
      `SELECT s.key, l.debit::text, l.credit::text FROM move_line l LEFT JOIN account_setting s ON s.account_id = l.account_id AND s.key IN ('bank', 'purchase_expense', 'crew_payable')
        WHERE l.move_id = $1 ORDER BY l.debit DESC`, [done.move_id])).rows);
    expect(lines).toEqual([{ key: "purchase_expense", debit: "700.00", credit: "0.00" }, { key: "bank", debit: "0.00", credit: "700.00" }]);
    expect((await listExpenses(boss, { toPay: true })).rows.map((r) => r.id)).not.toContain(e.id);
  });
});

describe("reset and split", () => {
  it("lets the person take back a claim still waiting, but not an approved one", async () => {
    const e = await claim(ann, { amount: "50.00" });
    await receipt(ann, e.id);
    await submitExpense(ann, e.id);
    await expect(resetExpense(bob, e.id)).rejects.toThrow();
    expect((await resetExpense(ann, e.id)).state).toBe("draft");
    await submitExpense(ann, e.id);
    await decideExpense(lead, e.id, "approve");
    await expect(resetExpense(ann, e.id)).rejects.toThrow("booked");
  });

  it("splits a draft into parts that add up exactly and carry the receipt", async () => {
    const e = await claim(ann, { amount: "300.00", description: "Hotel bill" });
    await receipt(ann, e.id);
    await expect(splitExpense(ann, e.id, [{ amount: "200.00" }, { amount: "99.99" }])).rejects.toThrow("add up to 299.99");
    await expect(splitExpense(ann, e.id, [{ amount: "300.00" }])).rejects.toThrow("at least two");
    await expect(splitExpense(ann, e.id, [{ amount: "250.00" }, { amount: "50.00", categoryId: mileage }])).rejects.toThrow("priced per unit");
    const parts = await splitExpense(ann, e.id, [{ amount: "210.00", description: "Room" }, { amount: "90.00", categoryId: meals, description: "Dinner" }]);
    expect(parts.map((p) => [p.amount, p.description])).toEqual([["210.00", "Room"], ["90.00", "Dinner"]]);
    expect(parts[1]).toMatchObject({ split_from_id: e.id, category_id: meals, state: "draft" });
    const family = await listExpenses(ann, { splitFamily: e.id });
    expect(family.total).toBe(2);
    expect(family.amount).toBe("300.00");
    expect(family.rows.every((r) => r.has_receipt)).toBe(true);
    expect((await getExpense(ann, e.id)).split_count).toBe(1);
    // The part can be sent: it has its own copy of the receipt link.
    expect((await submitExpense(ann, parts[1]!.id)).state).toBe("submitted");
  });
});

describe("lists and totals", () => {
  it("shows the reader's own amounts at each step", async () => {
    const totals = await myExpenseTotals(bob);
    expect(totals).toEqual({ toSubmit: "0.00", waiting: "0.00", toReimburse: "0.00" });
    const e = await claim(bob, { amount: "12.30" });
    expect((await myExpenseTotals(bob)).toSubmit).toBe("12.30");
    await receipt(bob, e.id);
    await submitExpense(bob, e.id);
    expect(await myExpenseTotals(bob)).toEqual({ toSubmit: "0.00", waiting: "12.30", toReimburse: "0.00" });
  });

  it("filters my team, still open, payer and field search, without widening what a person may see", async () => {
    const team = await listExpenses(lead, { team: true, pageSize: 200 });
    expect(team.rows.length).toBeGreaterThan(0);
    expect(team.rows.every((r) => r.employee_name === "Ann Rahman")).toBe(true);
    // Bob manages nobody and only sees his own.
    expect((await listExpenses(bob, { team: true })).total).toBe(0);
    expect((await listExpenses(bob, { employees: ["Ann"] })).total).toBe(0);
    expect((await listExpenses(boss, { payer: "company" })).rows.every((r) => r.payer === "company")).toBe(true);
    expect((await listExpenses(boss, { open: true, pageSize: 200 })).rows.every((r) => r.state !== "paid" && r.state !== "refused")).toBe(true);
    expect((await listExpenses(boss, { descriptions: ["dinner"] })).rows.map((r) => r.description)).toEqual(["Dinner"]);
  });

  it("analyses amounts by kind, in SQL, leaving refused claims out", async () => {
    const r = await expenseAnalysis(boss, "category");
    const meal = r.rows.find((x) => x.label === "Meals")!;
    expect(meal).toMatchObject({ count: 1, waiting: "90.00", total: "90.00" });
    const sum = r.rows.reduce((a, x) => a + Math.round(Number(x.total) * 100), 0);
    expect(Math.round(Number(r.total.total) * 100)).toBe(sum);
    // Bob only counts what he can read.
    expect((await expenseAnalysis(bob, "employee")).rows.map((x) => x.label)).toEqual(["Bob Karim"]);
  });
});
