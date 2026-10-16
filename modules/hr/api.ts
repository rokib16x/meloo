import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { addAttendance, deleteAttendance, updateAttendance, type ManualAttendance } from "./attendance";
import {
  addHoliday, cancelLeave, createAllocation, createEmployee, decideLeave, deleteAllocation, deleteDepartment, deleteEmployee, deleteHoliday, deleteJob, requestLeave, saveDepartment, saveJob, saveLeaveType, setEmployeeState, updateEmployee,
  type EmployeeInput, type LeaveInput,
} from "./service";

export const employees = defineResource({
  name: "employees", singular: "employee", title: "Employees", entity: "hr.employee", table: "hr_employee", label: "name",
  joins: "LEFT JOIN hr_job j ON j.id = r.job_id LEFT JOIN hr_department d ON d.id = r.department_id",
  fields: {
    number: { type: "text", readOnly: true },
    name: { type: "text", required: true },
    userId: { type: "ref", column: "user_id", description: "The person's sign-in account" },
    jobId: { type: "ref", column: "job_id", ref: "jobs" },
    jobName: { type: "text", expr: "j.name" },
    departmentId: { type: "ref", column: "department_id", ref: "departments" },
    departmentName: { type: "text", expr: "d.name" },
    managerId: { type: "ref", column: "manager_id", ref: "employees" },
    workEmail: { type: "text", column: "work_email" },
    workPhone: { type: "text", column: "work_phone" },
    hireDate: { type: "date", column: "hire_date" },
    state: { type: "enum", enum: ["active", "left"], readOnly: true },
    leftOn: { type: "date", column: "left_on", readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name", "r.number", "r.work_email", "j.name"], defaultSort: "name", statusField: "state", versionField: "updated_at",
  events: ["created", "updated", "left", "rejoined", "deleted"],
  create: (ctx, b) => createEmployee(ctx, b as EmployeeInput),
  update: (ctx, id, b) => updateEmployee(ctx, id, b as Partial<EmployeeInput>),
  remove: (ctx, id) => deleteEmployee(ctx, id),
  actions: {
    leave: { description: "Mark the person as having left", from: ["active"], input: { on: { type: "date" } }, run: (ctx, id, b) => setEmployeeState(ctx, id, "left", typeof b.on === "string" ? b.on : undefined) },
    rejoin: { description: "Mark the person as working here again", from: ["left"], run: (ctx, id) => setEmployeeState(ctx, id, "active") },
  },
});

export const departments = defineResource({
  name: "departments", singular: "department", title: "Departments", entity: "hr.department", table: "hr_department", label: "name",
  fields: { name: { type: "text", required: true } }, search: ["r.name"], defaultSort: "name",
  create: (ctx, b) => saveDepartment(ctx, b as { name: string }),
  update: (ctx, id, b) => saveDepartment(ctx, { id, name: String((b as { name?: string }).name ?? "") }),
  remove: (ctx, id) => deleteDepartment(ctx, id),
});

export const jobs = defineResource({
  name: "jobs", singular: "job", title: "Jobs", entity: "hr.job", table: "hr_job", label: "name",
  fields: { name: { type: "text", required: true }, departmentId: { type: "ref", column: "department_id", ref: "departments" }, description: { type: "text" } },
  search: ["r.name"], defaultSort: "name",
  create: (ctx, b) => saveJob(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveJob(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, jobs, id)).name) }),
  remove: (ctx, id) => deleteJob(ctx, id),
});

export const leaveTypes = defineResource({
  name: "leave-types", singular: "leave-type", title: "Kinds of leave", entity: "hr.leave_type", table: "hr_leave_type", label: "name",
  fields: { name: { type: "text", required: true }, paid: { type: "boolean" }, needsApproval: { type: "boolean", column: "needs_approval" }, needsAllocation: { type: "boolean", column: "needs_allocation" }, isActive: { type: "boolean", column: "is_active" } },
  search: ["r.name"], defaultSort: "name", activeField: "is_active",
  create: (ctx, b) => saveLeaveType(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveLeaveType(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, leaveTypes, id)).name) }),
});

export const holidays = defineResource({
  name: "holidays", singular: "holiday", title: "Company holidays", entity: "hr.holiday", table: "hr_holiday", label: "name",
  fields: { day: { type: "date", required: true }, name: { type: "text", required: true } }, search: ["r.name"], defaultSort: "day",
  create: (ctx, b) => addHoliday(ctx, b as { day: string; name: string }),
  remove: (ctx, id) => deleteHoliday(ctx, id),
});

export const leaveAllocations = defineResource({
  name: "leave-allocations", singular: "leave-allocation", title: "Leave allocations", entity: "hr.allocation", table: "hr_allocation", label: "note",
  fields: {
    employeeId: { type: "ref", column: "employee_id", ref: "employees", required: true },
    typeId: { type: "ref", column: "type_id", ref: "leave-types", required: true },
    days: { type: "decimal", required: true },
    validFrom: { type: "date", column: "valid_from", required: true },
    validTo: { type: "date", column: "valid_to" },
    note: { type: "text" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.note"], defaultSort: "-validFrom",
  create: (ctx, b) => createAllocation(ctx, b as Parameters<typeof createAllocation>[1]),
  remove: (ctx, id) => deleteAllocation(ctx, id),
});

export const leaveRequests = defineResource({
  name: "leave-requests", singular: "leave-request", title: "Time off requests", entity: "hr.leave", table: "hr_leave", label: "number",
  joins: "JOIN hr_employee e ON e.id = r.employee_id JOIN hr_leave_type t ON t.id = r.type_id",
  fields: {
    number: { type: "text", readOnly: true },
    employeeId: { type: "ref", column: "employee_id", ref: "employees", description: "Defaults to the token's owner" },
    employeeName: { type: "text", expr: "e.name" },
    typeId: { type: "ref", column: "type_id", ref: "leave-types", required: true },
    typeName: { type: "text", expr: "t.name" },
    dateFrom: { type: "date", column: "date_from", required: true },
    dateTo: { type: "date", column: "date_to" },
    halfDay: { type: "boolean", column: "half_day" },
    days: { type: "decimal", readOnly: true, description: "Working days, without weekends and company holidays" },
    reason: { type: "text" },
    state: { type: "enum", enum: ["requested", "approved", "refused", "cancelled"], readOnly: true },
    decisionNote: { type: "text", column: "decision_note", readOnly: true },
    decidedAt: { type: "datetime", column: "decided_at", readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.number", "e.name", "t.name"], defaultSort: "-dateFrom", statusField: "state", versionField: "updated_at",
  events: ["created", "approved", "refused", "cancelled"],
  create: (ctx, b) => requestLeave(ctx, b as unknown as LeaveInput),
  actions: {
    approve: { description: "Approve a request", from: ["requested"], input: { note: { type: "text" } }, run: (ctx, id, b) => decideLeave(ctx, id, "approve", typeof b.note === "string" ? b.note : undefined) },
    refuse: { description: "Refuse a request, with a reason", from: ["requested"], input: { note: { type: "text", required: true } }, run: (ctx, id, b) => decideLeave(ctx, id, "refuse", typeof b.note === "string" ? b.note : undefined) },
    cancel: { description: "Cancel a request or approved leave", from: ["requested", "approved"], run: (ctx, id) => cancelLeave(ctx, id) },
  },
});

export const attendances = defineResource({
  name: "attendances", singular: "attendance", title: "Attendance", entity: "hr.attendance", table: "hr_attendance", label: "check_in",
  joins: "JOIN hr_employee e ON e.id = r.employee_id",
  fields: {
    employeeId: { type: "ref", column: "employee_id", ref: "employees", required: true },
    employeeName: { type: "text", expr: "e.name" },
    checkIn: { type: "datetime", column: "check_in", required: true },
    checkOut: { type: "datetime", column: "check_out" },
    hours: { type: "decimal", expr: "round(extract(epoch FROM (COALESCE(r.check_out, now()) - r.check_in)) / 3600.0, 2)", readOnly: true },
    source: { type: "enum", enum: ["self", "manual"], readOnly: true },
    note: { type: "text" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["e.name", "r.note"], defaultSort: "-checkIn", versionField: "updated_at",
  events: ["created", "updated", "deleted"],
  create: (ctx, b) => addAttendance(ctx, b as ManualAttendance),
  update: (ctx, id, b) => updateAttendance(ctx, id, b as { checkIn?: string; checkOut?: string | null; note?: string }),
  remove: (ctx, id) => deleteAttendance(ctx, id),
});
