import { defineResource } from "@/platform/api/resource";
import { getRecord } from "@/platform/api/engine";
import { createSlot, deleteRole, deleteSlot, claimOpenShift, saveRole, updateSlot, type SlotInput } from "./service";

export const planningSlots = defineResource({
  name: "shifts", singular: "shift", title: "Shifts", entity: "planning.slot", table: "plan_slot", label: "starts_at",
  joins: "LEFT JOIN hr_employee e ON e.id = r.employee_id LEFT JOIN plan_role pr ON pr.id = r.role_id",
  fields: {
    employeeId: { type: "ref", column: "employee_id", ref: "employees" }, employeeName: { type: "text", expr: "e.name" },
    roleId: { type: "ref", column: "role_id", ref: "shift-roles" }, roleName: { type: "text", expr: "pr.name" },
    startsAt: { type: "datetime", column: "starts_at", required: true }, endsAt: { type: "datetime", column: "ends_at", required: true },
    hours: { type: "decimal", expr: "round(extract(epoch FROM (r.ends_at - r.starts_at)) / 3600.0, 2)", readOnly: true },
    note: { type: "text" }, status: { type: "enum", enum: ["draft", "published"], readOnly: true },
    createdAt: { type: "datetime", column: "created_at", readOnly: true },
  },
  search: ["e.name", "pr.name"], defaultSort: "startsAt", statusField: "status", versionField: "updated_at",
  events: ["created", "updated", "claimed", "deleted"],
  create: (ctx, b) => createSlot(ctx, b as SlotInput),
  update: (ctx, id, b) => updateSlot(ctx, id, b as Partial<SlotInput>),
  remove: (ctx, id) => deleteSlot(ctx, id),
  actions: { claim: { description: "Take an open published shift for yourself", run: (ctx, id) => claimOpenShift(ctx, id) } },
});

export const shiftRoles = defineResource({
  name: "shift-roles", singular: "shift-role", title: "Shift roles", entity: "planning.role", table: "plan_role", label: "name",
  fields: { name: { type: "text", required: true }, isActive: { type: "boolean", column: "is_active" } },
  search: ["r.name"], defaultSort: "name", activeField: "is_active",
  create: (ctx, b) => saveRole(ctx, b as { name: string }),
  update: async (ctx, id, b) => saveRole(ctx, { ...(b as object), id, name: String((b as { name?: string }).name ?? (await getRecord(ctx, shiftRoles, id)).name) }),
  remove: (ctx, id) => deleteRole(ctx, id),
});
