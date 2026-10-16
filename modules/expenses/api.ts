import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { createExpense, decideExpense, deleteExpense, payExpense, saveCategory, submitExpense, updateExpense, type ExpenseInput } from "./service";

export const expenseCategories = defineResource({
  name: "expense-categories", singular: "expense-category", title: "Kinds of expense", entity: "expenses.category", table: "expense_category", label: "name",
  fields: { name: { type: "text", required: true }, isActive: { type: "boolean", column: "is_active" } },
  search: ["r.name"], defaultSort: "name", activeField: "is_active",
  create: (ctx, b) => saveCategory(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveCategory(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, expenseCategories, id)).name) }),
});

export const expenses = defineResource({
  name: "expenses", singular: "expense", title: "Expense claims", entity: "expenses.expense", table: "expense", label: "number",
  joins: "JOIN hr_employee e ON e.id = r.employee_id JOIN expense_category c ON c.id = r.category_id",
  fields: {
    number: { type: "text", readOnly: true },
    employeeId: { type: "ref", column: "employee_id", ref: "employees", description: "Defaults to the token's owner" },
    employeeName: { type: "text", expr: "e.name" },
    categoryId: { type: "ref", column: "category_id", ref: "expense-categories", required: true },
    categoryName: { type: "text", expr: "c.name" },
    description: { type: "text", required: true },
    expenseDate: { type: "date", column: "expense_date", required: true },
    amount: { type: "money", required: true },
    state: { type: "enum", enum: ["draft", "submitted", "approved", "refused", "paid"], readOnly: true },
    decisionNote: { type: "text", column: "decision_note", readOnly: true },
    paidOn: { type: "date", column: "paid_on", readOnly: true },
    moveId: { type: "ref", column: "move_id", readOnly: true, description: "The accounting entry made when it was approved" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.number", "r.description", "e.name", "c.name"], defaultSort: "-expenseDate", statusField: "state", versionField: "updated_at",
  events: ["created", "updated", "submitted", "approved", "refused", "paid", "deleted"],
  create: (ctx, b) => createExpense(ctx, b as unknown as ExpenseInput),
  update: (ctx, id, b) => updateExpense(ctx, id, b as Partial<ExpenseInput>),
  remove: (ctx, id) => deleteExpense(ctx, id),
  actions: {
    submit: { description: "Send the claim for approval (a receipt must be attached)", from: ["draft", "refused"], run: (ctx, id) => submitExpense(ctx, id) },
    approve: { description: "Approve the claim", from: ["submitted"], run: (ctx, id) => decideExpense(ctx, id, "approve") },
    refuse: { description: "Refuse the claim, with a reason", from: ["submitted"], input: { note: { type: "text", required: true } }, run: (ctx, id, b) => decideExpense(ctx, id, "refuse", typeof b.note === "string" ? b.note : undefined) },
    pay: { description: "Pay an approved claim back", from: ["approved"], input: { journalId: { type: "ref" }, date: { type: "date" } }, run: (ctx, id, b) => payExpense(ctx, id, { journalId: typeof b.journalId === "string" ? b.journalId : undefined, date: typeof b.date === "string" ? b.date : undefined }) },
  },
});
