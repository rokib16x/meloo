import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { cancelTask, createProject, createTask, deleteProject, deleteStage, deleteTask, deleteTime, logTime, moveTask, reopenTask, saveStage, setProjectState, updateProject, updateTask, updateTime, type ProjectInput, type TaskInput, type TimeInput } from "./service";

export const projects = defineResource({
  name: "projects", singular: "project", title: "Projects", entity: "projects.project", table: "project", label: "name",
  joins: "LEFT JOIN party c ON c.id = r.customer_id",
  fields: {
    number: { type: "text", readOnly: true },
    name: { type: "text", required: true },
    customerId: { type: "ref", column: "customer_id", ref: "contacts" },
    customerName: { type: "text", expr: "c.name" },
    managerId: { type: "ref", column: "manager_id" },
    description: { type: "text" },
    state: { type: "enum", enum: ["active", "closed"], readOnly: true },
    startDate: { type: "date", column: "start_date" },
    endDate: { type: "date", column: "end_date" },
    billable: { type: "boolean" },
    hourlyRate: { type: "money", column: "hourly_rate" },
    allocatedHours: { type: "decimal", column: "allocated_hours" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.name", "r.number", "c.name"], defaultSort: "-createdAt", statusField: "state", versionField: "updated_at",
  events: ["created", "updated", "closed", "reopened", "deleted"],
  create: (ctx, b) => createProject(ctx, b as ProjectInput),
  update: (ctx, id, b) => updateProject(ctx, id, b as Partial<ProjectInput>),
  remove: (ctx, id) => deleteProject(ctx, id),
  actions: {
    close: { description: "Close the project", from: ["active"], run: (ctx, id) => setProjectState(ctx, id, "closed") },
    reopen: { description: "Reopen a closed project", from: ["closed"], run: (ctx, id) => setProjectState(ctx, id, "active") },
  },
});

export const tasks = defineResource({
  name: "tasks", singular: "task", title: "Tasks", entity: "projects.task", table: "project_task", label: "title",
  joins: "JOIN project p ON p.id = r.project_id JOIN project_stage s ON s.id = r.stage_id",
  fields: {
    number: { type: "text", readOnly: true },
    title: { type: "text", required: true },
    projectId: { type: "ref", column: "project_id", ref: "projects", required: true },
    projectName: { type: "text", expr: "p.name" },
    stageId: { type: "ref", column: "stage_id", ref: "task-stages" },
    stageName: { type: "text", expr: "s.name" },
    state: { type: "enum", enum: ["open", "done", "cancelled"], readOnly: true },
    priority: { type: "integer", description: "0 normal to 3 very high" },
    assigneeId: { type: "ref", column: "assignee_id" },
    deadline: { type: "date" },
    plannedHours: { type: "decimal", column: "planned_hours" },
    parentId: { type: "ref", column: "parent_id", ref: "tasks" },
    description: { type: "text" },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.title", "r.number", "p.name"], defaultSort: "-createdAt", statusField: "state", versionField: "updated_at",
  events: ["created", "updated", "moved", "cancelled", "reopened", "deleted"],
  create: (ctx, b) => createTask(ctx, b as unknown as TaskInput),
  update: (ctx, id, b) => updateTask(ctx, id, b as Partial<TaskInput>),
  remove: (ctx, id) => deleteTask(ctx, id),
  actions: {
    move: { description: "Move to another stage", from: ["open", "done"], input: { stageId: { type: "ref", required: true } }, run: (ctx, id, b) => moveTask(ctx, id, String(b.stageId ?? "")) },
    cancel: { description: "Cancel the task", from: ["open", "done"], run: (ctx, id) => cancelTask(ctx, id) },
    reopen: { description: "Reopen a finished or cancelled task", from: ["done", "cancelled"], run: (ctx, id) => reopenTask(ctx, id) },
  },
});

export const taskStages = defineResource({
  name: "task-stages", singular: "task-stage", title: "Task stages", entity: "projects.stage", table: "project_stage", label: "name",
  fields: { name: { type: "text", required: true }, seq: { type: "integer" }, isDone: { type: "boolean", column: "is_done" } },
  search: ["r.name"], defaultSort: "seq",
  create: (ctx, b) => saveStage(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveStage(ctx, { id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, taskStages, id)).name), seq: (b as { seq?: number }).seq, isDone: (b as { isDone?: boolean }).isDone }),

  remove: (ctx, id) => deleteStage(ctx, id),
});

export const timesheets = defineResource({
  name: "timesheets", singular: "timesheet", title: "Timesheet lines", entity: "projects.timesheet", table: "timesheet_line", label: "description",
  fields: {
    projectId: { type: "ref", column: "project_id", ref: "projects", required: true },
    taskId: { type: "ref", column: "task_id", ref: "tasks" },
    userId: { type: "ref", column: "user_id", readOnly: true },
    workDate: { type: "date", column: "work_date", required: true },
    hours: { type: "decimal", required: true },
    description: { type: "text" },
    billable: { type: "boolean" },
    invoiceId: { type: "ref", column: "invoice_id", readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["r.description"], defaultSort: "-workDate",
  create: (ctx, b) => logTime(ctx, b as unknown as TimeInput),
  update: (ctx, id, b) => updateTime(ctx, id, b as Partial<TimeInput>),
  remove: (ctx, id) => deleteTime(ctx, id),
});
