import { defineModule } from "@/platform/modules/define";

/** Hold a sensitive action (confirming a big purchase order, posting a large bill) until a second person approves it. */
export default defineModule({
  name: "approvals",
  version: "0.1.0",
  label: "Approvals",
  category: "Control",
  application: true,
  depends: ["base"],
  entities: { "approvals.rule": { table: "approval_rule", shared: true } },
  ownedTables: ["approval_rule"],
  // A request is a record of who asked and who decided: it stays.
  appendOnlyTables: ["approval_request"],
  groups: [{ key: "approvals.manager", label: "Approvals: Manager (set the rules, see every request)", implies: ["base.user"] }],
  acl: [{ group: "approvals.manager", entity: "approvals.rule", read: true, write: true, create: true, delete: true }],
  // Everyone can open it: you see your own requests, and the requests waiting for you to decide.
  menus: [{ key: "approvals.root", label: "Approvals", route: "/approvals", groups: ["base.user"], sequence: 12 }],
  roles: [{ name: "Approvals Manager", groups: ["approvals.manager"] }],
});
