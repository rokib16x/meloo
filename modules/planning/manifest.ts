import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "planning",
  version: "0.2.0",
  label: "Planning",
  category: "People",
  application: true,
  depends: ["hr"],
  entities: { "planning.slot": { table: "plan_slot", shared: true }, "planning.role": { table: "plan_role", shared: true }, "planning.template": { table: "plan_template", shared: true } },
  ownedTables: ["plan_template", "plan_slot", "plan_role"],
  groups: [
    { key: "planning.user", label: "Planning: Employee (own published shifts, take open shifts)", implies: ["hr.user"] },
    { key: "planning.manager", label: "Planning: Manager (plan, publish)", implies: ["planning.user", "hr.approver"] },
  ],
  acl: [
    { group: "planning.user", entity: "planning.slot", read: true },
    { group: "planning.user", entity: "planning.role", read: true },
    { group: "planning.user", entity: "planning.template", read: true },
    { group: "planning.manager", entity: "planning.slot", read: true, write: true, create: true, delete: true, actions: ["publish"] },
    { group: "planning.manager", entity: "planning.role", read: true, write: true, create: true, delete: true },
    { group: "planning.manager", entity: "planning.template", read: true, write: true, create: true, delete: true },
  ],
  rules: [
    // Staff see published shifts: their own and the open ones they could take.
    { name: "Staff see published shifts", entity: "planning.slot", group: "planning.user", predicate: { all: [{ field: "status", op: "eq", value: "published" }] } },
    // Group rules are OR-ed and the manager inherits the employee's, so the manager needs an explicit all-rows rule to see drafts.
    { name: "Planners see all shifts", entity: "planning.slot", group: "planning.manager", predicate: { all: [] } },
  ],
  menus: [{ key: "planning.root", label: "Planning", route: "/planning", groups: ["planning.user"], sequence: 30 }],
  roles: [
    { name: "Planning Employee", groups: ["planning.user"] },
    { name: "Planner", groups: ["planning.manager"] },
  ],
});
