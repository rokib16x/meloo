import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { confirmRun, createContract, createRun, deleteComponent, deleteRun, endContract, payRun, recomputeRun, saveComponent, type ContractInput } from "./service";

export const payComponents = defineResource({
  name: "pay-components", singular: "pay-component", title: "Pay components", entity: "payroll.component", table: "pay_component", label: "name",
  fields: { name: { type: "text", required: true }, kind: { type: "enum", enum: ["earning", "deduction"] }, calc: { type: "enum", enum: ["fixed", "percent"] }, isActive: { type: "boolean", column: "is_active" } },
  search: ["r.name"], defaultSort: "name", activeField: "is_active",
  create: (ctx, b) => saveComponent(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveComponent(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, payComponents, id)).name) }),
  remove: (ctx, id) => deleteComponent(ctx, id),
});

export const payContracts = defineResource({
  name: "pay-contracts", singular: "pay-contract", title: "Salary contracts", entity: "payroll.contract", table: "pay_contract", label: "start_date",
  joins: "JOIN hr_employee e ON e.id = r.employee_id",
  fields: {
    employeeId: { type: "ref", column: "employee_id", ref: "employees", required: true }, employeeName: { type: "text", expr: "e.name" },
    basic: { type: "money", required: true }, startDate: { type: "date", column: "start_date", required: true }, endDate: { type: "date", column: "end_date" }, note: { type: "text" },
    lines: { type: "json", expr: "COALESCE((SELECT json_agg(json_build_object('componentId', l.component_id, 'value', l.value)) FROM pay_contract_line l WHERE l.contract_id = r.id), '[]'::json)", readOnly: true, description: "Components of the contract; write them with the contract as [{componentId, value}]" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["e.name"], defaultSort: "-startDate",
  create: (ctx, b) => createContract(ctx, b as ContractInput),
  actions: { end: { description: "End the contract on a date", input: { endDate: { type: "date", required: true } }, run: (ctx, id, b) => endContract(ctx, id, String(b.endDate ?? "")) } },
});

export const payRuns = defineResource({
  name: "pay-runs", singular: "pay-run", title: "Pay runs", entity: "payroll.run", table: "pay_run", label: "number",
  fields: {
    number: { type: "text", readOnly: true }, month: { type: "date", required: true }, status: { type: "enum", enum: ["draft", "confirmed", "paid"], readOnly: true },
    confirmedAt: { type: "datetime", column: "confirmed_at", readOnly: true }, paidAt: { type: "datetime", column: "paid_at", readOnly: true },
    net: { type: "money", expr: "COALESCE((SELECT sum(s.net) FROM pay_slip s WHERE s.run_id = r.id), 0)", readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.number"], defaultSort: "-month", statusField: "status", versionField: "updated_at",
  events: ["created", "confirmed", "paid", "deleted"],
  create: (ctx, b) => createRun(ctx, String((b as { month?: string }).month ?? "")),
  remove: (ctx, id) => deleteRun(ctx, id),
  actions: {
    recompute: { description: "Work the payslips out again", from: ["draft"], run: async (ctx, id) => { await recomputeRun(ctx, id); return getRecord(ctx, payRuns, id); } },
    confirm: { description: "Freeze the run and book it", from: ["draft"], run: (ctx, id) => confirmRun(ctx, id) },
    pay: { description: "Mark the run as paid", from: ["confirmed"], input: { journalId: { type: "ref" }, date: { type: "date" } }, run: (ctx, id, b) => payRun(ctx, id, { journalId: typeof b.journalId === "string" ? b.journalId : undefined, date: typeof b.date === "string" ? b.date : undefined }) },
  },
});

export const paySlips = defineResource({
  name: "payslips", singular: "payslip", title: "Payslips", entity: "payroll.slip", table: "pay_slip", label: "id",
  joins: "JOIN hr_employee e ON e.id = r.employee_id JOIN pay_run pr ON pr.id = r.run_id",
  fields: {
    runId: { type: "ref", column: "run_id", ref: "pay-runs", readOnly: true }, month: { type: "date", expr: "pr.month", readOnly: true },
    employeeId: { type: "ref", column: "employee_id", ref: "employees", readOnly: true }, employeeName: { type: "text", expr: "e.name" },
    status: { type: "enum", enum: ["draft", "confirmed", "paid"], readOnly: true },
    basic: { type: "money", readOnly: true }, earnings: { type: "money", readOnly: true }, unpaidDeduction: { type: "money", column: "unpaid_deduction", readOnly: true },
    gross: { type: "money", readOnly: true }, deductions: { type: "money", readOnly: true }, net: { type: "money", readOnly: true },
  },
  search: ["e.name"], defaultSort: "-month",
});
