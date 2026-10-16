import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "dashboards",
  version: "0.1.0",
  label: "Dashboards",
  category: "Productivity",
  application: true,
  depends: ["base"],
  entities: { "dashboards.board": { table: "dash_board", shared: true }, "dashboards.tile": { table: "dash_tile", shared: true } },
  ownedTables: ["dash_tile", "dash_board"],
  groups: [
    { key: "dashboards.user", label: "Dashboards: Member (own boards, and shared ones to look at)", implies: ["base.user"] },
    { key: "dashboards.manager", label: "Dashboards: Manager (change and remove any board)", implies: ["dashboards.user"] },
  ],
  acl: [
    { group: "dashboards.user", entity: "dashboards.board", read: true, write: true, create: true, delete: true },
    { group: "dashboards.user", entity: "dashboards.tile", read: true, write: true, create: true, delete: true },
    { group: "dashboards.manager", entity: "dashboards.board", read: true, write: true, create: true, delete: true, actions: ["manage"] },
  ],
  menus: [{ key: "dashboards.root", label: "Dashboards", route: "/dashboards", groups: ["dashboards.user"], sequence: 24 }],
  roles: [
    { name: "Dashboards Member", groups: ["dashboards.user"] },
    { name: "Dashboards Manager", groups: ["dashboards.manager"] },
  ],
});
