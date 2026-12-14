import type { Tx } from "@/platform/db/pool";
import { defineModule } from "@/platform/modules/define";

async function seedDefaults(tx: Tx, tenantId: string): Promise<void> {
  for (const [i, [name, done]] of ([["To do", false], ["In progress", false], ["In review", false], ["Done", true]] as const).entries()) {
    await tx.query("INSERT INTO project_stage (tenant_id, name, seq, is_done) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [tenantId, name, (i + 1) * 10, done]);
  }
}

export default defineModule({
  name: "projects",
  version: "0.4.0",
  label: "Projects",
  category: "Services",
  application: true,
  depends: ["base", "contacts"],
  entities: {
    "projects.project": { table: "project", shared: true },
    "projects.task": { table: "project_task", shared: true },
    "projects.stage": { table: "project_stage", shared: true },
    "projects.timesheet": { table: "timesheet_line", shared: true },
    "projects.milestone": { table: "project_milestone", shared: true },
  },
  ownedTables: ["timesheet_timer", "timesheet_line", "project_task_dep", "project_task", "project_milestone", "project", "project_stage"],
  groups: [
    { key: "projects.reader", label: "Projects: Read only", implies: ["base.user", "contacts.reader"], scopable: true },
    { key: "projects.user", label: "Projects: Team member (tasks, own hours)", implies: ["projects.reader"] },
    { key: "projects.manager", label: "Projects: Manager (projects, setup, everyone's hours)", implies: ["projects.user"] },
  ],
  acl: [
    ...["projects.project", "projects.task", "projects.stage", "projects.milestone"].map((entity) => ({ group: "projects.reader", entity, read: true })),
    { group: "projects.user", entity: "projects.task", read: true, write: true, create: true },
    // A team member logs and edits their own hours; the rules below limit them to their own lines.
    { group: "projects.user", entity: "projects.timesheet", read: true, write: true, create: true, delete: true },
    { group: "projects.manager", entity: "projects.project", read: true, write: true, create: true, delete: true, actions: ["export"] },
    { group: "projects.manager", entity: "projects.task", read: true, write: true, create: true, delete: true },
    { group: "projects.manager", entity: "projects.stage", read: true, write: true, create: true, delete: true },
    { group: "projects.manager", entity: "projects.milestone", read: true, write: true, create: true, delete: true },
    { group: "projects.manager", entity: "projects.timesheet", read: true, write: true, create: true, delete: true, actions: ["export"] },
  ],
  rules: [
    { name: "Team members see and change their own hours", entity: "projects.timesheet", group: "projects.user", predicate: { all: [{ field: "user_id", op: "eq", value: "$user.id" }] } },
    // A manager inherits the member rule, and group rules are OR-ed, so managers need an explicit all-rows rule.
    { name: "Managers see everyone's hours", entity: "projects.timesheet", group: "projects.manager", predicate: { all: [] } },
  ],
  menus: [{ key: "projects.root", label: "Projects", route: "/projects", groups: ["projects.reader"], sequence: 26 }],
  roles: [
    { name: "Projects Reader", groups: ["projects.reader"] },
    { name: "Projects Team Member", groups: ["projects.user"] },
    { name: "Projects Manager", groups: ["projects.manager"] },
  ],
  async install({ tx, tenantId }) {
    await seedDefaults(tx, tenantId);
  },
});
