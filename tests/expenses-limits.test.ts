import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee } from "../modules/hr/service";
import { createExpense, getExpense, listCategories, saveCategory, submitExpense } from "../modules/expenses/service";
import { catalogue as cat } from "../modules/index";
import { attachFile } from "../src/platform/files/service";
import { UserError } from "../src/platform/errors";
import { listRoles, setUserRoles } from "../src/platform/identity/admin";
import { installModules } from "../src/platform/modules/installer";
import { ForbiddenError, type Ctx } from "../src/platform/security/authorize";
import { catalogue, closePools, freshDb, newTenant, newUser } from "./helpers";

let boss: Ctx, ann: Ctx, bob: Ctx, meals: string, fuel: string;
const TODAY = new Date().toISOString().slice(0, 10);
const claim = (c: Ctx, categoryId: string, amount: string) => createExpense(c, { categoryId, description: "Team lunch", expenseDate: TODAY, amount });
const receipt = (c: Ctx, id: string) => attachFile(c, cat, { entity: "expenses.expense", recordId: id, name: "receipt.txt", data: Buffer.from("receipt") });

beforeAll(async () => {
  await freshDb();
  const t = await newTenant("explimit");
  await installModules(t, catalogue, ["expenses"]);
  boss = await newUser(t, "boss", "Owner");
  const roles = await listRoles(boss);
  const id = (n: string) => roles.find((r) => r.name === n)!.id;
  await setUserRoles(boss, boss.userId, ["Owner", "HR Officer", "Expenses Officer"].map(id));
  ann = await newUser(t, "ann");
  bob = await newUser(t, "bob");
  await setUserRoles(boss, ann.userId, [id("Expenses Employee")]);
  await setUserRoles(boss, bob.userId, [id("Expenses Employee")]);
  await createEmployee(boss, { name: "Ann Rahman", userId: ann.userId });
  await createEmployee(boss, { name: "Bob Karim", userId: bob.userId });
  const cats = await listCategories(boss);
  meals = cats.find((c) => c.name === "Meals")!.id;
  fuel = cats.find((c) => c.name === "Fuel")!.id;
  await saveCategory(boss, { id: meals, name: "Meals", maxPerClaim: "1000", maxPerMonth: "2500", receiptOver: "300" });
});
afterAll(closePools);

describe("expense limits", () => {
  it("are kept by officers and read back with the category", async () => {
    expect((await listCategories(ann)).find((c) => c.id === meals)).toMatchObject({ max_per_claim: "1000.00", max_per_month: "2500.00", receipt_over: "300.00" });
    await expect(saveCategory(ann, { id: meals, name: "Meals", maxPerClaim: "1" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(saveCategory(boss, { id: meals, name: "Meals", maxPerClaim: "-5" })).rejects.toBeInstanceOf(UserError);
    await expect(saveCategory(boss, { id: meals, name: "Meals", maxPerClaim: "abc" })).rejects.toBeInstanceOf(UserError);
    await expect(saveCategory(boss, { id: meals, name: "Meals", maxPerClaim: "1000", maxPerMonth: "500" })).rejects.toThrow("can't be lower");
  });

  it("stop a claim over the limit per claim, with what to do about it", async () => {
    const big = await claim(ann, meals, "1200");
    await receipt(ann, big.id);
    await expect(submitExpense(ann, big.id)).rejects.toThrow("limited to 1000.00 each");
    expect((await getExpense(ann, big.id)).state).toBe("draft");
  });

  it("add up what a person already claimed in the month, and leave other people alone", async () => {
    for (const amount of ["900", "900"]) {
      const c = await claim(ann, meals, amount);
      await receipt(ann, c.id);
      await submitExpense(ann, c.id);
    }
    const third = await claim(ann, meals, "800");
    await receipt(ann, third.id);
    await expect(submitExpense(ann, third.id)).rejects.toThrow("700.00 is left");
    const bobs = await claim(bob, meals, "800");
    await receipt(bob, bobs.id);
    await expect(submitExpense(bob, bobs.id)).resolves.toMatchObject({ state: "submitted" });
  });

  it("ask for a receipt only above the threshold, and always when there is none set", async () => {
    const small = await claim(bob, meals, "250");
    await expect(submitExpense(bob, small.id)).resolves.toMatchObject({ state: "submitted" }); // under 300: no receipt needed
    const medium = await claim(bob, meals, "350");
    await expect(submitExpense(bob, medium.id)).rejects.toThrow("Attach the receipt");
    const petrol = await claim(bob, fuel, "50");
    await expect(submitExpense(bob, petrol.id)).rejects.toThrow("Attach the receipt"); // Fuel has no threshold
  });

  it("can be lifted again by clearing the field", async () => {
    await saveCategory(boss, { id: meals, name: "Meals", maxPerClaim: "", maxPerMonth: "", receiptOver: "" });
    expect((await listCategories(boss)).find((c) => c.id === meals)).toMatchObject({ max_per_claim: null, max_per_month: null, receipt_over: null });
    const big = await claim(ann, meals, "5000");
    await receipt(ann, big.id);
    await expect(submitExpense(ann, big.id)).resolves.toMatchObject({ state: "submitted" });
  });
});
