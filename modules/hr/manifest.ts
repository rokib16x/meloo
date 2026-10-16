import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  await tx.query("INSERT INTO hr_setting (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING", [tenantId]);
  for (const [name, paid, approval, allocation] of [["Annual leave", true, true, true], ["Sick leave", true, true, false], ["Unpaid leave", false, true, false]] as const) {
    await tx.query("INSERT INTO hr_leave_type (tenant_id, name, paid, needs_approval, needs_allocation) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [tenantId, name, paid, approval, allocation]);
  }
}

export default defineModule({
  name: "hr",
  version: "0.4.0",
  label: "People",
  category: "People",
  application: true,
  depends: ["base"],
  entities: {
    "hr.employee": { table: "hr_employee", shared: true },
    "hr.private": { table: "hr_employee_private", shared: true },
    "hr.department": { table: "hr_department", shared: true },
    "hr.job": { table: "hr_job", shared: true },
    "hr.leave_type": { table: "hr_leave_type", shared: true },
    "hr.allocation": { table: "hr_allocation", shared: true },
    "hr.holiday": { table: "hr_holiday", shared: true },
    "hr.leave": { table: "hr_leave", shared: true },
    "hr.attendance": { table: "hr_attendance", shared: true },
    "hr.skill": { table: "hr_skill", shared: true },
    "hr.resume": { table: "hr_resume_line", shared: true },
  },
  ownedTables: ["hr_resume_line", "hr_employee_skill", "hr_skill", "hr_accrual_run", "hr_accrual_plan", "hr_attendance", "hr_leave", "hr_holiday", "hr_allocation", "hr_leave_type", "hr_employee_private", "hr_employee", "hr_job", "hr_department", "hr_setting"],
  groups: [
    { key: "hr.user", label: "People: Employee (directory, own time off)", implies: ["base.user"] },
    { key: "hr.approver", label: "People: Team lead (decides time off of their team)", implies: ["hr.user"] },
    { key: "hr.officer", label: "People: HR officer (everyone's records and time off)", implies: ["hr.approver"] },
  ],
  acl: [
    ...["hr.employee", "hr.department", "hr.job", "hr.leave_type", "hr.holiday"].map((entity) => ({ group: "hr.user", entity, read: true })),
    // Own private details, own allocations and own requests; the rules below narrow them.
    { group: "hr.user", entity: "hr.private", read: true, write: true },
    { group: "hr.user", entity: "hr.allocation", read: true },
    { group: "hr.user", entity: "hr.leave", read: true, create: true, write: true },
    // Checking in and out is done through the service; changing recorded times needs the "adjust" action, which only HR officers hold.
    { group: "hr.user", entity: "hr.attendance", read: true, create: true, write: true },
    { group: "hr.approver", entity: "hr.leave", read: true, write: true, create: true, actions: ["approve"] },
    { group: "hr.officer", entity: "hr.employee", read: true, write: true, create: true, delete: true, actions: ["export"] },
    { group: "hr.officer", entity: "hr.private", read: true, write: true, create: true },
    ...["hr.department", "hr.job", "hr.leave_type", "hr.holiday", "hr.allocation"].map((entity) => ({ group: "hr.officer", entity, read: true, write: true, create: true, delete: true })),
    { group: "hr.officer", entity: "hr.leave", read: true, write: true, create: true, delete: true, actions: ["approve", "export"] },
    { group: "hr.officer", entity: "hr.attendance", read: true, write: true, create: true, delete: true, actions: ["adjust", "export"] },
    // Skills are in the directory for everyone; the resume is read by the people who manage others, and kept by HR.
    { group: "hr.user", entity: "hr.skill", read: true },
    { group: "hr.approver", entity: "hr.resume", read: true },
    { group: "hr.officer", entity: "hr.skill", read: true, write: true, create: true, delete: true },
    { group: "hr.officer", entity: "hr.resume", read: true, write: true, create: true, delete: true },
  ],
  rules: [
    { name: "People see their own private details", entity: "hr.private", group: "hr.user", predicate: { all: [{ field: "user_id", op: "eq", value: "$user.id" }] } },
    { name: "HR officers see all private details", entity: "hr.private", group: "hr.officer", predicate: { all: [] } },
    { name: "People see their own allocations", entity: "hr.allocation", group: "hr.user", predicate: { all: [{ field: "user_id", op: "eq", value: "$user.id" }] } },
    { name: "HR officers see all allocations", entity: "hr.allocation", group: "hr.officer", predicate: { all: [] } },
    { name: "People see their own time off", entity: "hr.leave", group: "hr.user", predicate: { all: [{ field: "user_id", op: "eq", value: "$user.id" }] } },
    { name: "Team leads see the requests sent to them", entity: "hr.leave", group: "hr.approver", predicate: { all: [{ field: "approver_id", op: "eq", value: "$user.id" }] } },
    { name: "People see their own attendance", entity: "hr.attendance", group: "hr.user", predicate: { all: [{ field: "user_id", op: "eq", value: "$user.id" }] } },
    { name: "HR officers see all attendance", entity: "hr.attendance", group: "hr.officer", predicate: { all: [] } },
    // Group rules are OR-ed and the officer inherits the two narrower ones, so the officer needs an explicit all-rows rule.
    { name: "HR officers see all time off", entity: "hr.leave", group: "hr.officer", predicate: { all: [] } },
  ],
  menus: [{ key: "hr.root", label: "People", route: "/hr", groups: ["hr.user"], sequence: 27 }],
  roles: [
    { name: "Employee", groups: ["hr.user"] },
    { name: "Team Lead", groups: ["hr.approver"] },
    { name: "HR Officer", groups: ["hr.officer"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
