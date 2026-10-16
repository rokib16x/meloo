import { defineModule } from "@/platform/modules/define";

export default defineModule({
  name: "todo",
  version: "0.1.0",
  label: "To-do",
  category: "Productivity",
  application: true,
  depends: ["base"],
  entities: { "todo.item": { table: "todo_item", shared: true } },
  ownedTables: ["todo_item"],
  groups: [{ key: "todo.user", label: "To-do: Member (own list)", implies: ["base.user"] }],
  acl: [{ group: "todo.user", entity: "todo.item", read: true, write: true, create: true, delete: true }],
  // A list is private: each person sees only what they put on it, whatever their other roles.
  rules: [{ name: "People see their own to-dos", entity: "todo.item", group: "todo.user", predicate: { all: [{ field: "owner_id", op: "eq", value: "$user.id" }] } }],
  menus: [{ key: "todo.root", label: "To-do", route: "/todo", groups: ["todo.user"], sequence: 22 }],
  roles: [{ name: "To-do Member", groups: ["todo.user"] }],
});
