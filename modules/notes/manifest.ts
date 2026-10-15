import { defineModule } from "@/platform/modules/define";

/**
 * Sample app used to prove the module system. Copy its shape for real modules:
 * groups form a ladder, ACLs say what each group may do, rules say which rows.
 */
export default defineModule({
  name: "notes",
  version: "0.1.0",
  label: "Notes",
  category: "Productivity",
  application: true,
  depends: ["base"],
  entities: { "notes.note": { table: "note" } },
  ownedTables: ["note"],
  groups: [
    { key: "notes.user", label: "Notes: Member (own notes)", implies: ["base.user"] },
    { key: "notes.manager", label: "Notes: Manager (all notes)", implies: ["notes.user"] },
    { key: "notes.reader", label: "Notes: Auditor (read all)", implies: ["base.user"] },
  ],
  acl: [
    { group: "notes.user", entity: "notes.note", read: true, write: true, create: true, delete: true },
    { group: "notes.manager", entity: "notes.note", read: true, write: true, create: true, delete: true, actions: ["export", "archive"] },
    { group: "notes.reader", entity: "notes.note", read: true, actions: ["export"] },
  ],
  rules: [
    { name: "Members see their own notes", entity: "notes.note", group: "notes.user", predicate: { all: [{ field: "owner_id", op: "eq", value: "$user.id" }] } },
    // Group rules are OR-ed, and a manager inherits the member rule, so managers need an explicit "all rows" rule.
    { name: "Managers see all notes", entity: "notes.note", group: "notes.manager", predicate: { all: [] } },
    { name: "Auditors read all notes", entity: "notes.note", group: "notes.reader", predicate: { all: [] }, appliesTo: ["read"] },
  ],
  menus: [{ key: "notes.root", label: "Notes", route: "/notes", groups: ["notes.user", "notes.reader"], sequence: 20 }],
  roles: [
    { name: "Notes Member", groups: ["notes.user"] },
    { name: "Notes Manager", groups: ["notes.manager"] },
    { name: "Notes Auditor", groups: ["notes.reader"] },
  ],
});
